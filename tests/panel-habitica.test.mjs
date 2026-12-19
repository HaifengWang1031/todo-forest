// The Habitica side of the panel: the connect form in settings, saving the
// credentials to their own file, the passes the user starts with Connect or
// Sync now, persisted errors and rate limits, disconnecting, closing, and the
// promise that the token never reaches anything but that file. The plugin
// makes no background API calls.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs/promises";
import * as path from "path";
import { bootPanel, click, dayKey, callVal, findById, flush, textOf, allStrings, waitFor } from "./helpers.mjs";
import { makeServer, fetchFor, habiticaFailure } from "./fake-habitica.mjs";
import { REQUEST_TIMEOUT_MS } from "../src/habitica/habitica-client.js";

const USER = "user_12345678"; // masked as "user…5678"
const TOKEN = "secret_token_abc";

// Wait for a pass started after `since` to settle: startSync bumps
// panel.habiticaController.sync.finished and clears panel.habiticaController.sync.promise when the pass finishes.
const waitSync = async (panel, since) => {
  await waitFor(() => panel.habiticaController.sync.finished > since);
  await flush();
  await panel.store.whenSaved();
  return panel.habiticaController.sync.lastSummary;
};

// Press Sync now and wait for the pass that click starts.
const syncNow = async (panel, cx) => {
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-sync", cx);
  return waitSync(panel, since);
};

const stateWithTodo = () => ({
  todos: [{ id: "t1", text: "写周报", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
});

test("habitica: the settings card shows the connect form, masks the token and labels the inputs", async () => {
  let fetched = 0;
  const fetchImpl = async () => {
    fetched += 1;
    throw new Error("no request is expected without credentials");
  };
  const { panel, cx, credFile, cleanup } = await bootPanel("hab-form", { fetchImpl });
  assert.equal(panel.habiticaController.habitica.status, "missing");
  assert.equal(panel.habiticaController.habitica.client, null);
  assert.equal(panel.habiticaController.habitica.maskedId, "");
  assert.equal(fetched, 0);
  click(panel.render(cx), "tf-settings", cx);
  const root = panel.render(cx);
  const text = textOf(root);
  assert.match(text, /Habitica/);
  assert.match(text, /连接成功后会立即同步一次/);
  assert.match(text, /发生改动会自动同步/);
  assert.match(text, /按设置的周期自动更新一次（默认 24 小时）/);
  assert.match(text, /文件权限 0600/);
  assert.match(text, /保存时数据目录收紧为 0700/);
  const userRow = findById(root, "tf-habitica-user");
  const tokenRow = findById(root, "tf-habitica-token");
  assert.ok(userRow);
  assert.ok(tokenRow);
  assert.ok(findById(root, "tf-habitica-connect"));
  assert.equal(userRow._children[0].tag, "input");
  assert.equal(tokenRow._children[0].tag, "input");
  assert.equal(callVal(userRow._children[0], "accessibility_label"), "用户 ID");
  assert.equal(callVal(tokenRow._children[0], "accessibility_label"), "API 令牌");
  assert.equal(panel.habiticaTokenInput.masked, true);
  assert.equal(panel.habiticaUserInput.masked ?? false, false);
  assert.equal(panel.habiticaUserInput.opts.placeholder, "Habitica User ID");
  assert.equal(panel.habiticaTokenInput.opts.placeholder, "Habitica API Token");
  await assert.rejects(fs.stat(credFile), /ENOENT/);
  await cleanup();
});

test("habitica: malformed credentials show a localized error and write nothing", async () => {
  const { panel, cx, credFile, cleanup } = await bootPanel("hab-invalid");
  click(panel.render(cx), "tf-settings", cx);
  panel.habiticaUserInput.set_value("bad id!");
  panel.habiticaTokenInput.set_value("token_ok");
  click(panel.render(cx), "tf-habitica-connect", cx);
  await flush();
  assert.equal(panel.ui.habitica.habiticaFormError, "userId");
  assert.equal(panel.habiticaController.habitica.status, "missing");
  assert.match(textOf(panel.render(cx)), /用户 ID 格式不对/);
  await assert.rejects(fs.stat(credFile), /ENOENT/);

  panel.habiticaUserInput.set_value(USER);
  panel.habiticaTokenInput.set_value("bad token!");
  click(panel.render(cx), "tf-habitica-connect", cx);
  await flush();
  assert.equal(panel.ui.habitica.habiticaFormError, "apiToken");
  assert.match(textOf(panel.render(cx)), /API 令牌格式不对/);
  await assert.rejects(fs.stat(credFile), /ENOENT/);

  // Switching the language rewords the form and the error, and remakes the inputs.
  click(panel.render(cx), "tf-lang-en", cx);
  const en = panel.render(cx);
  const enText = textOf(en);
  assert.match(enText, /Connect/);
  assert.match(enText, /API token is malformed/);
  assert.doesNotMatch(enText.replace(/中文/g, ""), /[\u4e00-\u9fff]/);
  assert.equal(panel.habiticaUserInput.opts.placeholder, "Habitica User ID");
  assert.equal(panel.habiticaTokenInput.masked, true);
  await cleanup();
});

test("habitica: connecting saves a private credential file, syncs both ways and leaks nothing", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const day = dayKey();
  const { panel, cx, g, credFile, home, saved, cleanup } = await bootPanel("hab-connect", {
    state: {
      todos: [
        {
          id: "t1",
          text: "写周报",
          note: "周五前",
          sub: [
            { id: "s1", text: "收集数据", done: true },
            { id: "s2", text: "发给老板", done: false },
          ],
          done: false,
          createdAt: 1,
          doneAt: null,
        },
      ],
      dailies: [
        {
          id: "d1",
          text: "阅读文献",
          note: "30 分钟",
          createdAt: 1,
          startDate: day,
          paused: false,
          repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: Number(day.slice(8, 10)) },
          doneDays: [],
          sub: [],
          subDoneDay: null,
          subDoneIds: [],
        },
      ],
    },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  panel.habiticaUserInput.set_value(USER);
  panel.habiticaTokenInput.set_value(TOKEN);
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-connect", cx);
  await waitSync(panel, since);
  assert.equal(panel.habiticaController.habitica.status, "ready");

  // The credential file is separate, private, and holds exactly the two values.
  const stat = await fs.stat(credFile);
  assert.equal(stat.mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(await fs.readFile(credFile, "utf8")), { version: 1, userId: USER, apiToken: TOKEN });
  assert.equal(panel.habiticaUserInput.value(), "");
  assert.equal(panel.habiticaTokenInput.value(), "");
  assert.equal(panel.habiticaController.habitica.maskedId, "user…5678");
  assert.equal(panel.habiticaController.habitica.client !== null, true);

  // Remote tasks and checklist items exist, and the local state is linked.
  const remoteTodos = [...server.tasks.values()].filter((t) => t.type === "todo");
  const remoteDailies = [...server.tasks.values()].filter((t) => t.type === "daily");
  assert.equal(remoteTodos.length, 1);
  assert.equal(remoteDailies.length, 1);
  assert.deepEqual(remoteTodos[0].checklist.map((c) => [c.text, c.completed]), [
    ["收集数据", true],
    ["发给老板", false],
  ]);
  const t1 = panel.state.todos[0];
  assert.equal(t1.habitica.id, remoteTodos[0].id);
  assert.equal(t1.habitica.snapshot.text, "写周报");
  assert.equal(t1.sub[0].hid, remoteTodos[0].checklist[0].id);
  assert.equal(t1.sub[1].hid, remoteTodos[0].checklist[1].id);
  const d1 = panel.state.dailies[0];
  assert.equal(d1.habitica.id, remoteDailies[0].id);
  assert.equal(panel.state.habitica.timezoneOffset, -480);
  assert.ok(panel.state.habitica.lastSyncAt > 0);
  assert.equal(panel.state.habitica.lastError, null);

  // The connected card shows the masked id and the actions.
  let root = panel.render(cx);
  let text = textOf(root);
  assert.match(text, /已连接 · user…5678/);
  assert.match(text, /上次同步/);
  assert.match(text, /自动同步：/);
  assert.ok(findById(root, "tf-habitica-sync"));
  assert.ok(findById(root, "tf-habitica-disconnect"));
  assert.doesNotMatch(text, new RegExp(USER));

  // A local edit only queues the debounced automatic pass; Sync now pushes
  // it at once and cancels the queued pass.
  panel.input.set_value("新待办");
  panel.input.handlers.submit[0]({}, cx);
  assert.equal(panel.state.todos.length, 2);
  await panel.store.whenSaved();
  assert.equal(server.callsOf("createTasks").length, 2, "no pass ran for the local edit");
  server.clearCalls();
  await syncNow(panel, cx);
  assert.equal(server.callsOf("createTasks").length, 1);
  const created = panel.state.todos.find((t) => t.text === "新待办");
  assert.ok(created.habitica?.id);
  assert.ok([...server.tasks.values()].some((t) => t.text === "新待办" && t.id === created.habitica.id));

  // The token and the full user id stay out of state, backups, shared state,
  // notifications and everything the panel draws.
  click(panel.render(cx), "tf-backup", cx);
  await waitFor(() => panel.ui.settings.backupDone === true);
  await panel.store.whenSaved();
  const stateText = await fs.readFile(path.join(home, "data/todo-forest/state.json"), "utf8");
  const backupDir = path.join(home, "data/todo-forest/backups");
  const backups = (await fs.readdir(backupDir)).filter((n) => n.startsWith("state-"));
  assert.ok(backups.length >= 1);
  const surfaces = [stateText, JSON.stringify(g.shared ? [...g.shared.entries()] : [])];
  for (const name of backups) surfaces.push(await fs.readFile(path.join(backupDir, name), "utf8"));
  surfaces.push(JSON.stringify(g.notifications), JSON.stringify(g.sounds), JSON.stringify(panel.ui));
  root = panel.render(cx);
  surfaces.push(allStrings(root).join(" | "));
  for (const surface of surfaces) {
    assert.doesNotMatch(surface, new RegExp(TOKEN), "the token must not leak");
  }
  assert.doesNotMatch(stateText, new RegExp(USER));
  assert.doesNotMatch(allStrings(root).join(" | "), new RegExp(USER));
  const savedState = await saved();
  assert.equal(savedState.habitica.lastSyncAt > 0, true);
  assert.equal(JSON.stringify(savedState).includes(TOKEN), false);
  await cleanup();
});

test("habitica: startup loads saved credentials; an account that never synced waits for Sync now", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("hab-start", {
    state: stateWithTodo(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  assert.equal(panel.habiticaController.habitica.maskedId, "user…5678");
  await flush();
  assert.equal(server.calls.length, 0, "no background request at startup");
  assert.equal(panel.state.habitica.lastSyncAt, 0);

  click(panel.render(cx), "tf-settings", cx);
  let text = textOf(panel.render(cx));
  assert.match(text, /已连接 · user…5678/);
  assert.match(text, /尚未同步/);
  await syncNow(panel, cx);
  assert.ok(server.calls.length > 0);
  assert.ok(panel.state.habitica.lastSyncAt > 0);
  assert.equal(panel.state.habitica.lastError, null);
  const t1 = panel.state.todos[0];
  assert.ok(t1.habitica?.id);
  assert.ok(server.tasks.has(t1.habitica.id));
  text = textOf(panel.render(cx));
  assert.doesNotMatch(text, /尚未同步/);
  await cleanup();
});

test("habitica: a persisted blocked window and error survive a restart", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const blockedUntil = Date.now() + 90000;
  const at = Date.now() - 5000;
  const { panel, cx, cleanup } = await bootPanel("hab-restart", {
    state: {
      todos: [{ id: "t1", text: "写周报", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
      habitica: {
        lastSyncAt: 123,
        lastError: { kind: "rate-limit", status: 429, message: "slow down", at },
        blockedUntil,
        timezoneOffset: 0,
        ignored: [],
      },
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  await flush();
  assert.equal(server.calls.length, 0, "startup does not hit Habitica");
  assert.equal(panel.habiticaController.habitica.status, "ready");
  assert.equal(panel.state.habitica.blockedUntil, blockedUntil);
  assert.equal(panel.state.habitica.lastError.kind, "rate-limit");
  click(panel.render(cx), "tf-settings", cx);
  let text = textOf(panel.render(cx));
  assert.match(text, /限流/);
  assert.match(text, /slow down/, "the recorded error message stays visible");
  // Sync now inside the window does nothing and leaves the state intact.
  click(panel.render(cx), "tf-habitica-sync", cx);
  await flush();
  assert.equal(server.calls.length, 0);
  assert.equal(panel.state.habitica.blockedUntil, blockedUntil);
  // Once the window has passed the same button runs a pass and clears it.
  panel.state.habitica.blockedUntil = Date.now() - 1;
  await syncNow(panel, cx);
  assert.ok(server.calls.length > 0);
  assert.equal(panel.state.habitica.lastError, null);
  assert.equal(panel.state.habitica.blockedUntil, 0);
  text = textOf(panel.render(cx));
  assert.doesNotMatch(text, /限流/);
  await cleanup();
});

test("habitica: an auth error is shown with its message and Sync now retries", async () => {
  const server = makeServer();
  server.setIntercept(() => habiticaFailure("auth", 401, "You cannot do that"));
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("hab-auth", {
    state: stateWithTodo(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  assert.equal(server.calls.length, 0);
  click(panel.render(cx), "tf-settings", cx);
  await syncNow(panel, cx);
  assert.equal(panel.state.habitica.lastError.kind, "auth");
  assert.equal(panel.state.habitica.lastError.status, 401);
  assert.match(panel.state.habitica.lastError.message, /You cannot do that/);
  assert.equal(panel.state.habitica.lastSyncAt, 0);
  let root = panel.render(cx);
  let text = textOf(root);
  assert.match(text, /Habitica 凭据无效或已失效/);
  assert.match(text, /You cannot do that/);

  // A tick never starts a pass on its own.
  const calls = server.calls.length;
  panel.tick(cx);
  await flush();
  assert.equal(server.calls.length, calls);
  assert.equal(panel.habiticaController.sync.running, false);

  // The manual button retries, and a good pass clears the error.
  server.setIntercept(null);
  server.clearCalls();
  await syncNow(panel, cx);
  assert.ok(server.calls.length > 0);
  assert.equal(panel.state.habitica.lastError, null);
  assert.ok(panel.state.habitica.lastSyncAt > 0);
  assert.ok(panel.state.todos[0].habitica?.id);
  root = panel.render(cx);
  text = textOf(root);
  assert.doesNotMatch(text, /凭据无效/);
  assert.doesNotMatch(text, /You cannot do that/);
  await cleanup();
});

test("habitica: a rate limit blocks requests until its window passes", async () => {
  const server = makeServer();
  let limited = true;
  server.setIntercept(() =>
    limited
      ? habiticaFailure("rate-limit", 429, "Rate limit exceeded", {
          retryAfterMs: 90000,
          rate: { limit: 30, remaining: 0, resetInMs: 90000 },
        })
      : null,
  );
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("hab-rate", {
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  await syncNow(panel, cx);
  const now = Date.now();
  assert.equal(panel.state.habitica.lastError.kind, "rate-limit");
  assert.ok(panel.state.habitica.blockedUntil >= now + 80000, "blockedUntil follows the rate-limit window");
  let root = panel.render(cx);
  assert.match(textOf(root), /限流/);
  // Neither the manual button nor a tick runs inside the blocked window.
  const calls = server.calls.length;
  click(root, "tf-habitica-sync", cx);
  panel.tick(cx);
  await flush();
  assert.equal(server.calls.length, calls);
  assert.equal(panel.habiticaController.sync.running, false);

  // After the window, Sync now runs a pass and the error clears.
  limited = false;
  panel.state.habitica.blockedUntil = Date.now() - 1;
  server.clearCalls();
  await syncNow(panel, cx);
  assert.ok(server.calls.length > 0);
  assert.equal(panel.state.habitica.lastError, null);
  assert.equal(panel.state.habitica.blockedUntil, 0);
  root = panel.render(cx);
  assert.doesNotMatch(textOf(root), /限流/);
  await cleanup();
});

test("habitica: disconnecting asks first, deletes the credential file and returns to the form", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const { panel, cx, credFile, home, cleanup } = await bootPanel("hab-disc", {
    state: {
      ...stateWithTodo(),
      habitica: {
        lastSyncAt: 555,
        lastError: null,
        blockedUntil: 0,
        timezoneOffset: -480,
        ignored: ["remote_old"],
      },
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  panel.habiticaController.sync.lastSummary = { ok: true, done: false, blocked: false, cancelled: false, error: null };
  click(panel.render(cx), "tf-settings", cx);
  let root = panel.render(cx);
  click(root, "tf-habitica-disconnect", cx);
  assert.equal(panel.ui.habitica.confirmDisconnect, true);
  root = panel.render(cx);
  assert.match(textOf(root), /断开后，本机保存的 Habitica 凭据会被删除/);
  assert.ok(findById(root, "tf-habitica-disconnect-yes"));
  assert.ok(findById(root, "tf-habitica-disconnect-no"));
  // Cancelling keeps the connection.
  click(root, "tf-habitica-disconnect-no", cx);
  assert.equal(panel.ui.habitica.confirmDisconnect, false);
  assert.equal(panel.habiticaController.habitica.status, "ready");
  // Escape backs out of the confirmation too.
  click(panel.render(cx), "tf-habitica-disconnect", cx);
  findById(panel.render(cx), "tf-root").handlers.keyDown[0]({ keystroke: "escape" }, cx);
  assert.equal(panel.ui.habitica.confirmDisconnect, false);
  assert.equal(panel.habiticaController.habitica.status, "ready");
  // Confirming removes the credentials and shows the form again.
  click(panel.render(cx), "tf-habitica-disconnect", cx);
  click(panel.render(cx), "tf-habitica-disconnect-yes", cx);
  await waitFor(() => panel.habiticaController.habitica.status === "missing");
  await assert.rejects(fs.stat(credFile), /ENOENT/);
  assert.equal(panel.habiticaController.habitica.client, null);
  assert.equal(panel.habiticaController.habitica.maskedId, "");
  assert.equal(panel.state.habitica.lastError, null);
  assert.equal(panel.state.habitica.blockedUntil, 0);
  assert.equal(panel.state.habitica.lastSyncAt, 0);
  assert.equal(panel.state.habitica.timezoneOffset, null);
  assert.deepEqual(panel.state.habitica.ignored, []);
  assert.equal(panel.habiticaController.sync.lastSummary, null, "disconnecting clears the last pass summary");
  await panel.store.whenSaved();
  const stateText = await fs.readFile(path.join(home, "data/todo-forest/state.json"), "utf8");
  assert.equal(stateText.includes(TOKEN), false);
  root = panel.render(cx);
  assert.ok(findById(root, "tf-habitica-connect"));
  assert.ok(findById(root, "tf-habitica-user"));
  assert.match(textOf(root), /连接成功后会立即同步一次/);
  // Nothing can start a pass after disconnecting.
  const calls = server.calls.length;
  panel.tick(cx);
  await flush();
  assert.equal(server.calls.length, calls);
  assert.equal(panel.habiticaController.sync.running, false);
  await cleanup();
});

test("habitica: a Sync now click cannot slip in while a disconnect is waiting", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const { panel, cx, credFile, cleanup } = await bootPanel("hab-race", {
    state: stateWithTodo(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  let releasePending;
  panel.habiticaController.sync.promise = new Promise((r) => {
    releasePending = r;
  });
  click(panel.render(cx), "tf-habitica-disconnect", cx);
  const beforeConfirm = cx.notifies;
  click(panel.render(cx), "tf-habitica-disconnect-yes", cx);
  assert.ok(cx.notifies > beforeConfirm, "disconnecting asks for a repaint right away");
  assert.equal(panel.ui.habitica.confirmDisconnect, false);
  assert.equal(panel.habiticaController.sync.disconnecting, true);
  assert.match(textOf(panel.render(cx)), /正在断开/);
  const pending = panel.habiticaController.sync.promise;
  click(panel.render(cx), "tf-habitica-sync", cx);
  await flush();
  assert.equal(panel.habiticaController.sync.promise, pending, "no new pass starts during disconnect");
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(server.calls.length, 0);
  releasePending();
  await waitFor(() => panel.habiticaController.habitica.status === "missing");
  assert.equal(panel.habiticaController.sync.disconnecting, false);
  assert.equal(panel.habiticaController.sync.running, false);
  await assert.rejects(fs.stat(credFile), /ENOENT/);
  await cleanup();
});

test("habitica: closing the panel releases the credential inputs and drops a late sync save", async () => {
  const server = makeServer();
  const baseFetch = fetchFor(server);
  let release;
  let started;
  const gate = new Promise((r) => {
    release = r;
  });
  const startedP = new Promise((r) => {
    started = r;
  });
  const fetchImpl = async (url, init) => {
    started();
    await gate;
    return baseFetch(url, init);
  };
  const { panel, cx, file, cleanup } = await bootPanel("hab-close", {
    state: stateWithTodo(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  click(panel.render(cx), "tf-habitica-sync", cx);
  await startedP;
  const p = panel.habiticaController.sync.promise;
  assert.equal(panel.habiticaController.sync.running, true);
  await panel.close();
  assert.equal(panel.habiticaUserInput.released, true);
  assert.equal(panel.habiticaTokenInput.released, true);
  assert.equal(panel.habiticaController.sync.closed, true);
  const notified = cx.notifies;
  release();
  await p;
  await flush();
  await panel.store.whenSaved();
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(panel.habiticaController.sync.promise, null, "the completion promise is cleared once the pass settles");
  assert.equal(panel.habiticaController.sync.lastSummary.cancelled, true, "closing cancels the pass at the next request boundary");
  assert.equal(cx.notifies, notified, "a closing panel is not repainted");
  // The pass stopped before creating anything; the disk was not touched.
  assert.equal(panel.state.todos[0].habitica, undefined, "no request ran after close");
  const disk = JSON.parse(await fs.readFile(file, "utf8"));
  assert.equal(disk.todos[0].habitica, undefined);
  assert.equal(disk.habitica?.lastSyncAt ?? 0, 0);
  // And a tick starts nothing after close.
  const calls = baseFetch.calls.length;
  panel.tick(cx);
  await flush();
  assert.equal(baseFetch.calls.length, calls);
  await cleanup();
});

test("habitica: an unreadable credential file shows a warning and lets the user enter new ones", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const { panel, cx, credFile, cleanup } = await bootPanel("hab-unreadable", {
    credentialsRaw: "{oops",
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "unreadable");
  assert.equal(panel.habiticaController.habitica.client, null);
  click(panel.render(cx), "tf-settings", cx);
  let text = textOf(panel.render(cx));
  assert.match(text, /已保存的凭据读不出来/);
  assert.ok(findById(panel.render(cx), "tf-habitica-connect"));

  panel.habiticaUserInput.set_value(USER);
  panel.habiticaTokenInput.set_value(TOKEN);
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-connect", cx);
  await waitSync(panel, since);
  const stat = await fs.stat(credFile);
  assert.equal(stat.mode & 0o777, 0o600);
  assert.equal((await fs.stat(path.dirname(credFile))).mode & 0o777, 0o700);
  assert.deepEqual(JSON.parse(await fs.readFile(credFile, "utf8")), { version: 1, userId: USER, apiToken: TOKEN });
  text = textOf(panel.render(cx));
  assert.match(text, /已连接/);
  assert.doesNotMatch(text, /读不出来/);
  await cleanup();
});

test("habitica: a pass stopped by its request budget says some tasks are left", async () => {
  const { panel, cx, cleanup } = await bootPanel("hab-partial", {
    credentials: { userId: USER, apiToken: TOKEN },
  });
  click(panel.render(cx), "tf-settings", cx);
  panel.habiticaController.sync.lastSummary = {
    ok: true,
    done: false,
    blocked: false,
    error: null,
    requests: 24,
    blockedUntil: 0,
    created: 0,
    updated: 0,
    pulled: 0,
    linked: 0,
    imported: 0,
    unlinked: 0,
  };
  assert.match(textOf(panel.render(cx)), /已达本次同步的请求上限/);
  panel.habiticaController.sync.lastSummary = { ...panel.habiticaController.sync.lastSummary, done: true };
  assert.doesNotMatch(textOf(panel.render(cx)), /已达本次同步的请求上限/);
  await cleanup();
});

test("habitica: undoing a rename or a checklist deletion pushes the undone value on the next pass", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("hab-undo", {
    state: {
      todos: [
        {
          id: "t1",
          text: "A",
          note: "",
          sub: [{ id: "s1", text: "子项", done: false }],
          done: false,
          createdAt: 1,
          doneAt: null,
        },
      ],
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  await syncNow(panel, cx);
  let remote = [...server.tasks.values()].find((t) => t.type === "todo");
  assert.equal(remote.text, "A");
  assert.equal(remote.checklist.length, 1);

  // Rename, sync the rename, undo it, sync again: the undone name wins.
  panel.mutate("renamed", () => {
    panel.state.todos[0].text = "B";
  }, cx);
  await syncNow(panel, cx);
  remote = [...server.tasks.values()].find((t) => t.type === "todo");
  assert.equal(remote.text, "B");
  assert.equal(panel.state.todos[0].habitica.snapshot.text, "B");
  click(panel.render(cx), "tf-undo", cx);
  assert.equal(panel.state.todos[0].text, "A");
  assert.equal(panel.state.todos[0].habitica.snapshot.text, "B", "the live snapshot is kept");
  await syncNow(panel, cx);
  remote = [...server.tasks.values()].find((t) => t.type === "todo");
  assert.equal(remote.text, "A");
  assert.equal(panel.state.todos[0].habitica.snapshot.text, "A");

  // Delete the checklist item, sync, undo, sync: it is created again.
  const oldHid = panel.state.todos[0].sub[0].hid;
  panel.mutate("deleted sub", () => {
    panel.state.todos[0].sub = [];
  }, cx);
  await syncNow(panel, cx);
  remote = [...server.tasks.values()].find((t) => t.type === "todo");
  assert.equal(remote.checklist.length, 0);
  click(panel.render(cx), "tf-undo", cx);
  assert.equal(panel.state.todos[0].sub.length, 1);
  assert.equal(panel.state.todos[0].sub[0].text, "子项");
  await syncNow(panel, cx);
  remote = [...server.tasks.values()].find((t) => t.type === "todo");
  assert.equal(remote.checklist.length, 1);
  assert.equal(remote.checklist[0].text, "子项");
  assert.equal(panel.state.todos[0].sub[0].hid, remote.checklist[0].id);
  assert.notEqual(remote.checklist[0].id, oldHid, "the recreated item gets the id Habitica assigned");
  await cleanup();
});

test("habitica: tasks detached from a deleted remote stay local and show a badge", async () => {
  const day = dayKey();
  const { panel, cx, cleanup } = await bootPanel("hab-detached", {
    state: {
      todos: [
        { id: "t1", text: "Weekly report", note: "", sub: [], done: false, createdAt: 1, doneAt: null, habiticaDetached: true },
      ],
      dailies: [
        {
          id: "d1",
          text: "Reading",
          note: "",
          createdAt: 1,
          startDate: day,
          paused: false,
          repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: Number(day.slice(8, 10)) },
          doneDays: [],
          sub: [],
          subDoneDay: null,
          subDoneIds: [],
          habiticaDetached: true,
        },
      ],
    },
  });
  assert.equal(panel.state.todos[0].habiticaDetached, true);
  assert.equal(panel.state.dailies[0].habiticaDetached, true);
  assert.match(textOf(panel.render(cx)), /仅本地/);
  click(panel.render(cx), "tf-settings", cx);
  click(panel.render(cx), "tf-lang-en", cx);
  const en = panel.render(cx);
  assert.match(textOf(en), /Local only/);
  assert.doesNotMatch(textOf(en).replace(/中文/g, ""), /[\u4e00-\u9fff]/);
  await cleanup();
});

test("habitica: a stalled request times out, clears Syncing and lets Disconnect finish", async () => {
  let fetches = 0;
  const fetchImpl = () => {
    fetches += 1;
    return new Promise(() => {});
  };
  const { panel, cx, credFile, cleanup } = await bootPanel("hab-hang", {
    state: { todos: [] },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-sync", cx);
  await waitFor(() => panel.habiticaController.sync.running === true);
  await waitFor(() => cx.timers.some((t) => t.kind === "after" && t.ms === REQUEST_TIMEOUT_MS));
  const timer = cx.timers.find((t) => t.kind === "after" && t.ms === REQUEST_TIMEOUT_MS);
  timer.fn(cx);
  await waitSync(panel, since);
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(fetches, 1);
  assert.equal(panel.state.habitica.lastError.kind, "timeout");
  assert.match(panel.state.habitica.lastError.message, /timed out/);
  const text = textOf(panel.render(cx));
  assert.match(text, /连接 Habitica 超时/);
  assert.match(text, /timed out/);
  click(panel.render(cx), "tf-habitica-disconnect", cx);
  click(panel.render(cx), "tf-habitica-disconnect-yes", cx);
  await waitFor(() => panel.habiticaController.habitica.status === "missing");
  await assert.rejects(fs.stat(credFile), /ENOENT/);
  await cleanup();
});

test("habitica: connected users can replace their credentials without disconnecting", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const { panel, cx, credFile, cleanup } = await bootPanel("hab-edit", {
    state: stateWithTodo(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  let root = panel.render(cx);
  assert.ok(findById(root, "tf-habitica-edit"));
  assert.equal(findById(root, "tf-habitica-reconnect"), null);
  click(root, "tf-habitica-edit", cx);
  root = panel.render(cx);
  assert.ok(findById(root, "tf-habitica-reconnect"));
  assert.equal(findById(root, "tf-habitica-sync"), null, "normal actions step aside while editing");
  panel.habiticaUserInput.set_value("stale_user");
  click(root, "tf-habitica-edit-cancel", cx);
  assert.equal(panel.ui.habitica.editingHabitica, false);
  assert.equal(panel.habiticaUserInput.value(), "");
  assert.ok(findById(panel.render(cx), "tf-habitica-sync"));

  // Opening the editor focuses User ID; a language switch keeps typed values;
  // Escape cancels the editor and clears them.
  click(panel.render(cx), "tf-habitica-edit", cx);
  assert.equal(panel.habiticaUserInput.focused, true);
  panel.habiticaUserInput.set_value("keep_user");
  panel.habiticaTokenInput.set_value("keep_token");
  click(panel.render(cx), "tf-lang-en", cx);
  assert.equal(panel.habiticaUserInput.value(), "keep_user");
  assert.equal(panel.habiticaTokenInput.value(), "keep_token");
  assert.equal(panel.habiticaUserInput.focused, true, "the language switch keeps the focus");
  click(panel.render(cx), "tf-lang-zh", cx);
  assert.equal(panel.habiticaUserInput.value(), "keep_user");
  assert.equal(panel.habiticaTokenInput.value(), "keep_token");
  assert.equal(panel.habiticaUserInput.focused, true);
  findById(panel.render(cx), "tf-root").handlers.keyDown[0]({ keystroke: "escape" }, cx);
  assert.equal(panel.ui.habitica.editingHabitica, false);
  assert.equal(panel.habiticaUserInput.value(), "");
  assert.equal(panel.habiticaTokenInput.value(), "");
  assert.ok(findById(panel.render(cx), "tf-habitica-sync"));

  click(panel.render(cx), "tf-habitica-edit", cx);
  panel.habiticaUserInput.set_value("new_user_87654321");
  panel.habiticaTokenInput.set_value("new_secret_token");
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-reconnect", cx);
  await waitSync(panel, since);
  assert.equal(panel.ui.habitica.editingHabitica, false);
  assert.equal(panel.habiticaController.habitica.maskedId, "new_…4321");
  assert.deepEqual(JSON.parse(await fs.readFile(credFile, "utf8")), {
    version: 1,
    userId: "new_user_87654321",
    apiToken: "new_secret_token",
  });
  assert.equal(panel.state.habitica.lastError, null);
  assert.equal(panel.state.habitica.timezoneOffset, 0);
  assert.ok(server.calls.length > 0);
  assert.equal(allStrings(panel.render(cx)).join(" | ").includes("new_secret_token"), false);
  await cleanup();
});

test("habitica: reconnecting resets account metadata and clears a stale partial note", async () => {
  const server = makeServer();
  const baseFetch = fetchFor(server);
  let release;
  let started;
  const gate = new Promise((r) => {
    release = r;
  });
  const startedP = new Promise((r) => {
    started = r;
  });
  let hold = true;
  const fetchImpl = async (url, init) => {
    if (hold) {
      hold = false;
      started();
      await gate;
    }
    return baseFetch(url, init);
  };
  const { panel, cx, cleanup } = await bootPanel("hab-reconnect-reset", {
    state: {
      ...stateWithTodo(),
      habitica: {
        lastSyncAt: 123456789,
        lastError: null,
        blockedUntil: 0,
        timezoneOffset: -480,
        ignored: ["remote_old"],
      },
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  panel.habiticaController.sync.lastSummary = { ok: true, done: false, blocked: false, cancelled: false, error: null };
  assert.match(textOf(panel.render(cx)), /已达本次同步的请求上限/);
  click(panel.render(cx), "tf-habitica-edit", cx);
  panel.habiticaUserInput.set_value("new_user_87654321");
  panel.habiticaTokenInput.set_value("new_secret_token");
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-reconnect", cx);
  await startedP;
  assert.equal(panel.habiticaController.sync.running, true);
  assert.equal(panel.state.habitica.lastSyncAt, 0, "the old account's last sync is cleared");
  assert.deepEqual(panel.state.habitica.ignored, [], "the old account's tombstones are cleared");
  assert.equal(panel.state.habitica.timezoneOffset, null, "the old account's timezone cache is cleared");
  assert.equal(panel.habiticaController.sync.lastSummary, null, "the old account's partial summary is cleared");
  const mid = textOf(panel.render(cx));
  assert.match(mid, /尚未同步/);
  assert.doesNotMatch(mid, /已达本次同步的请求上限/);
  release();
  const summary = await waitSync(panel, since);
  assert.equal(summary.ok, true);
  assert.ok(panel.state.habitica.lastSyncAt > 0);
  assert.equal(panel.state.habitica.timezoneOffset, 0);
  assert.equal(panel.state.habitica.lastError, null);
  await cleanup();
});

test("habitica: a pass stopped by the request budget shows the partial note for real", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const todos = [];
  for (let i = 0; i < 27; i++) {
    const id = "task_" + i;
    const text = "旧标题 " + i;
    server.add({ id, type: "todo", text });
    todos.push({
      id: "t" + i,
      text: "新标题 " + i,
      note: "",
      sub: [],
      done: false,
      createdAt: 1,
      doneAt: null,
      habitica: { id, syncedAt: 1, snapshot: { text, note: "", done: false, subs: [] } },
    });
  }
  const { panel, cx, cleanup } = await bootPanel("hab-real-budget", {
    state: {
      todos,
      habitica: { lastSyncAt: 1, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: [] },
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  const summary = await syncNow(panel, cx);
  assert.equal(summary.requests, 24);
  assert.equal(summary.done, false);
  assert.equal(summary.error, null);
  assert.equal(summary.updated, 20, "the profile and three list fetches leave 20 updates in the budget");
  assert.ok(panel.state.todos.some((t) => t.habitica.snapshot.text.startsWith("新标题")));
  assert.ok(panel.state.todos.some((t) => t.habitica.snapshot.text.startsWith("旧标题")));
  assert.match(textOf(panel.render(cx)), /已达本次同步的请求上限/);
  const second = await syncNow(panel, cx);
  assert.equal(second.done, true);
  assert.equal(second.error, null);
  assert.equal(second.updated, 7);
  assert.ok(panel.state.todos.every((t) => t.habitica.snapshot.text.startsWith("新标题")));
  assert.doesNotMatch(textOf(panel.render(cx)), /已达本次同步的请求上限/);
  await cleanup();
});

test("habitica: a response whose body hangs also times out and lets Disconnect finish", async () => {
  let fetches = 0;
  const fetchImpl = async () => {
    fetches += 1;
    return { status: 200, headers: { get: () => null }, json: () => new Promise(() => {}) };
  };
  const { panel, cx, credFile, cleanup } = await bootPanel("hab-body-hang", {
    state: { todos: [] },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-sync", cx);
  await waitFor(() => panel.habiticaController.sync.running === true);
  await waitFor(() =>
    cx.timers.some((t) => t.kind === "after" && t.ms === REQUEST_TIMEOUT_MS && !t.cancelled),
  );
  const timer = cx.timers.find((t) => t.kind === "after" && t.ms === REQUEST_TIMEOUT_MS && !t.cancelled);
  timer.fn(cx);
  await waitSync(panel, since);
  assert.equal(timer.cancelled, true, "the timeout task is cancelled once settled");
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(fetches, 1);
  assert.equal(panel.state.habitica.lastError.kind, "timeout");
  assert.match(panel.state.habitica.lastError.message, /timed out/);
  click(panel.render(cx), "tf-habitica-disconnect", cx);
  click(panel.render(cx), "tf-habitica-disconnect-yes", cx);
  await waitFor(() => panel.habiticaController.habitica.status === "missing");
  await assert.rejects(fs.stat(credFile), /ENOENT/);
  await cleanup();
});

test("habitica: an unexpected sync failure keeps an unexpired blocked window", async () => {
  const blockedUntil = Date.now() + 60000;
  const { panel, cx, cleanup } = await bootPanel("hab-catch", {
    state: {
      todos: [],
      habitica: { lastSyncAt: 7, lastError: null, blockedUntil, timezoneOffset: 0, ignored: [] },
    },
    credentials: { userId: USER, apiToken: TOKEN },
  });
  const done = panel.habiticaController.start(cx, async () => {
    throw new Error("kaboom secret " + TOKEN);
  });
  await done;
  await flush();
  await panel.store.whenSaved();
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(panel.habiticaController.sync.promise, null);
  assert.equal(panel.habiticaController.sync.lastSummary.blockedUntil, blockedUntil);
  assert.equal(panel.state.habitica.blockedUntil, blockedUntil);
  assert.equal(panel.state.habitica.lastError.kind, "api");
  assert.equal(panel.state.habitica.lastError.message, "sync failed unexpectedly");
  assert.equal(JSON.stringify(panel.state).includes(TOKEN), false);
  await cleanup();
});

test("habitica: an unexpected sync failure clears an expired blocked window", async () => {
  const blockedUntil = Date.now() - 1000;
  const { panel, cx, cleanup } = await bootPanel("hab-catch-old", {
    state: {
      todos: [],
      habitica: { lastSyncAt: 7, lastError: null, blockedUntil, timezoneOffset: 0, ignored: [] },
    },
    credentials: { userId: USER, apiToken: TOKEN },
  });
  const done = panel.habiticaController.start(cx, async () => {
    throw new Error("boom");
  });
  await done;
  await flush();
  await panel.store.whenSaved();
  assert.equal(panel.habiticaController.sync.promise, null);
  assert.equal(panel.habiticaController.sync.lastSummary.blockedUntil, 0);
  assert.equal(panel.state.habitica.blockedUntil, 0);
  assert.equal(panel.state.habitica.lastError.kind, "api");
  await cleanup();
});

test("habitica: a click context that expires after Connect is not reused to start the sync", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const { panel, cx, credFile, saved, cleanup } = await bootPanel("hab-stale-cx", { fetchImpl });
  click(panel.render(cx), "tf-settings", cx);
  panel.habiticaUserInput.set_value(USER);
  panel.habiticaTokenInput.set_value(TOKEN);
  let active = true;
  const guard = (name, fn) => (...args) => {
    if (!active) throw new Error("stale context: " + name);
    return fn(...args);
  };
  const clickCx = {
    notify: guard("notify", cx.notify),
    spawn: guard("spawn", cx.spawn),
    stop_propagation: cx.stop_propagation,
    timer: cx.timer,
  };
  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-habitica-connect", clickCx);
  // The runtime keeps a click handler's Context valid only during that call.
  active = false;
  await waitSync(panel, since);
  await flush();
  assert.equal(panel.habiticaController.habitica.status, "ready");
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(panel.habiticaController.sync.lastSummary.error, null);
  assert.equal(panel.habiticaController.sync.lastSummary.done, true);
  assert.ok(panel.habiticaController.sync.lastSummary.requests > 0);
  assert.ok((await saved()).habitica.lastSyncAt > 0);
  assert.ok((await fs.stat(credFile)).size > 0);
  await cleanup();
});

test("habitica: a failing spawn resets the running flag instead of freezing Sync now", async () => {
  const server = makeServer({ tzOffset: -480 });
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("hab-spawn-fail", {
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  const brokenCx = {
    notify: cx.notify,
    spawn: () => {
      throw new Error("stale context");
    },
    stop_propagation: cx.stop_propagation,
    timer: cx.timer,
  };
  click(panel.render(cx), "tf-habitica-sync", brokenCx);
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(panel.habiticaController.sync.promise, null);
  assert.match(textOf(panel.render(cx)), /立即同步/);
  await cleanup();
});

test("habitica: the mock spawn returns a Task handle, not a thenable", async () => {
  const { panel, cx, cleanup } = await bootPanel("hab-task-shape");
  const task = cx.spawn(async () => {});
  assert.equal(typeof task.cancel, "function");
  assert.equal(typeof task.is_done, "function");
  assert.equal(task.then, undefined);
  assert.equal(task.is_done(), false);
  await flush();
  assert.equal(task.is_done(), true);
  assert.equal(panel.habiticaController.sync.promise, null);
  await cleanup();
});

test("habitica: disconnecting while a request is in flight waits for the pass and cancels it", async () => {
  const server = makeServer();
  const baseFetch = fetchFor(server);
  let release;
  let started;
  const gate = new Promise((r) => {
    release = r;
  });
  const startedP = new Promise((r) => {
    started = r;
  });
  let first = true;
  const fetchImpl = async (url, init) => {
    if (first) {
      first = false;
      started();
      await gate;
    }
    return baseFetch(url, init);
  };
  const { panel, cx, credFile, saved, cleanup } = await bootPanel("hab-disconnect-inflight", {
    state: stateWithTodo(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  click(panel.render(cx), "tf-settings", cx);
  click(panel.render(cx), "tf-habitica-sync", cx);
  await startedP;
  assert.equal(panel.habiticaController.sync.running, true);
  click(panel.render(cx), "tf-habitica-disconnect", cx);
  click(panel.render(cx), "tf-habitica-disconnect-yes", cx);
  await flush();
  assert.equal(panel.habiticaController.sync.disconnecting, true);
  assert.equal(panel.habiticaController.sync.running, true);
  assert.match(textOf(panel.render(cx)), /正在断开/);
  assert.equal(panel.habiticaController.habitica.status, "ready", "credentials stay until the running pass settles");
  await assert.doesNotReject(fs.stat(credFile));
  release();
  await waitFor(() => panel.habiticaController.habitica.status === "missing");
  await flush();
  await panel.store.whenSaved();
  assert.equal(panel.habiticaController.sync.running, false);
  assert.equal(panel.habiticaController.sync.disconnecting, false);
  assert.equal(panel.habiticaController.sync.lastSummary, null, "disconnecting clears the last pass summary");
  assert.equal(baseFetch.calls.length, 1, "no further request after disconnect was requested");
  assert.equal((await saved()).habitica.lastSyncAt ?? 0, 0);
  await assert.rejects(fs.stat(credFile), /ENOENT/);
  assert.match(textOf(panel.render(cx)), /连接/);
  await cleanup();
});

test("habitica: closing the settings card cancels editing and a pending disconnect confirmation", async () => {
  const server = makeServer();
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("hab-close", {
    state: stateWithTodo(),
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  assert.equal(panel.habiticaController.habitica.status, "ready");
  click(panel.render(cx), "tf-settings", cx);
  click(panel.render(cx), "tf-habitica-edit", cx);
  assert.equal(panel.ui.habitica.editingHabitica, true);
  assert.equal(panel.ui.habitica.habiticaFocus, "user");
  panel.habiticaUserInput.set_value("bad user");
  panel.habiticaTokenInput.set_value("typed_token");
  click(panel.render(cx), "tf-habitica-reconnect", cx);
  assert.equal(panel.ui.habitica.editingHabitica, true, "an invalid form leaves the editor open");
  assert.equal(panel.ui.habitica.habiticaFormError, "userId");
  assert.equal(panel.habiticaUserInput.value(), "bad user");

  // Closing the settings card clears the editor, its error/focus and secrets.
  click(panel.render(cx), "tf-settings", cx);
  assert.equal(panel.ui.settings.showSettings, false);
  assert.equal(panel.ui.habitica.editingHabitica, false);
  assert.equal(panel.ui.habitica.habiticaFocus, null);
  assert.equal(panel.ui.habitica.habiticaFormError, null);
  assert.equal(panel.ui.habitica.confirmDisconnect, false);
  assert.equal(panel.habiticaUserInput.value(), "");
  assert.equal(panel.habiticaTokenInput.value(), "");
  assert.equal(panel.habiticaController.habitica.status, "ready", "closing the card leaves the connection alone");

  // Reopening shows the connected actions; closing with a disconnect prompt
  // pending cancels the prompt instead of leaving it armed.
  click(panel.render(cx), "tf-settings", cx);
  let root = panel.render(cx);
  assert.ok(findById(root, "tf-habitica-sync"));
  assert.equal(findById(root, "tf-habitica-reconnect"), null);
  click(root, "tf-habitica-disconnect", cx);
  assert.equal(panel.ui.habitica.confirmDisconnect, true);
  click(panel.render(cx), "tf-settings", cx);
  assert.equal(panel.ui.settings.showSettings, false);
  assert.equal(panel.ui.habitica.confirmDisconnect, false);
  assert.equal(panel.habiticaController.habitica.status, "ready");
  assert.equal(server.calls.length, 0, "no request was sent by opening, closing or invalid input");
  await cleanup();
});
