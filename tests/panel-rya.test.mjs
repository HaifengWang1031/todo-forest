// The RYA card in the panel: pending candidates lock linked dailies, confirm
// scores only the ticked ones and settles the day, failures stay retryable,
// empty days settle without scoring, and both Habitica links call open_url.
import test from "node:test";
import assert from "node:assert/strict";
import { bootPanel, click, dayKey, findById, flush, textOf, waitFor } from "./helpers.mjs";
import { makeServer, fetchFor, habiticaFailure } from "./fake-habitica.mjs";
const { localDayToIso } = await import("../src/habitica/habitica-mapping.js");
const { toggleDaily, toggleDailySub } = await import("../src/tasks/dailies.js");
const { confirmRya, toggleRyaCandidate } = await import("../src/habitica/habitica-actions.js");

const USER = "user_12345678";
const TOKEN = "secret_token_abc";
const TZ = new Date().getTimezoneOffset();
const TODAY = dayKey();
const YESTERDAY = dayKey(-1);
const repeat = { m: true, t: true, w: true, th: true, f: true, s: true, su: true };
const days = [true, true, true, true, true, true, true];

const waitSync = async (panel, since) => {
  await waitFor(() => panel.habiticaController.sync.finished > since);
  await flush();
  await panel.store.whenSaved();
  return panel.habiticaController.sync.lastSummary;
};

const habiticaMeta = (over = {}) => ({
  lastSyncAt: Date.now(),
  lastError: null,
  blockedUntil: 0,
  timezoneOffset: TZ,
  ignored: [],
  ...over,
});

const remoteDaily = (id, text, over = {}) => ({
  id,
  type: "daily",
  text,
  notes: "",
  frequency: "daily",
  everyX: 1,
  startDate: localDayToIso(YESTERDAY, TZ),
  repeat: { ...repeat },
  daysOfMonth: [],
  weeksOfMonth: [],
  yesterDaily: true,
  completed: false,
  checklist: [],
  ...over,
});

const localDaily = (id, text, over = {}) => ({
  id,
  text,
  note: "",
  createdAt: 1,
  startDate: TODAY,
  paused: false,
  repeat: { freq: "daily", every: 1, days: [...days], monthDay: Number(TODAY.slice(8, 10)) },
  doneDays: [],
  sub: [],
  subDoneDay: null,
  subDoneIds: [],
  ...over,
});

const linkedDaily = (id, remoteId, text, over = {}) =>
  localDaily(id, text, {
    startDate: YESTERDAY,
    doneDays: [YESTERDAY, TODAY],
    sub: [{ id: "s1", text: "Checklist item", done: false }],
    habitica: {
      id: remoteId,
      syncedAt: 1,
      snapshot: {
        text,
        note: "",
        startDate: YESTERDAY,
        repeat: { freq: "daily", every: 1, days: [...days], monthDay: Number(YESTERDAY.slice(8, 10)) },
        doneDay: TODAY,
        done: true,
      },
    },
    ...over,
  });

test("rya: ticking candidates and confirming scores only the selection and unlocks dailies", async () => {
  const server = makeServer({ needsCron: true, tzOffset: TZ });
  server.add(remoteDaily("r1", "Read"));
  server.add(remoteDaily("r2", "Gym"));
  const fetchImpl = fetchFor(server);
  const { panel, cx, saved, cleanup } = await bootPanel("rya-confirm", {
    state: {
      dailies: [
        linkedDaily("d1", "r1", "Read"),
        linkedDaily("d2", "r2", "Gym"),
        localDaily("dlocal", "Local only"),
      ],
      habitica: habiticaMeta({
        rya: {
          needed: true,
          day: YESTERDAY,
          candidates: [
            { id: "r1", text: "Read" },
            { id: "r2", text: "Gym" },
          ],
        },
      }),
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });

  let root = panel.render(cx);
  assert.ok(findById(root, "tf-rya"));
  let text = textOf(root);
  assert.match(text, /确认昨天的每日任务/);
  assert.match(text, /待确认日期/);
  assert.match(text, /Read/);
  assert.match(text, /Gym/);
  assert.match(text, /确认并开始新的一天/);
  assert.match(text, /今日 0\/1/);
  assert.match(text, /待确认 2/);
  assert.ok(findById(root, "tf-rya-check-r1"));
  assert.ok(findById(root, "tf-rya-check-r2"));
  assert.equal(findById(root, "tf-dcheck-d1"), null, "a linked daily is locked");
  assert.equal(findById(root, "tf-dcheck-d2"), null, "a linked daily is locked");
  assert.ok(findById(root, "tf-dcheck-dlocal"), "an unlinked daily stays usable");

  // Both locked dailies refuse direct actions and sub-item ticks, and the
  // expanded checklist hides its tick box while RYA is pending.
  const beforeLocked = JSON.stringify(panel.state.dailies);
  toggleDaily(panel, "d1", cx);
  toggleDailySub(panel, "d1", "s1", cx);
  assert.equal(JSON.stringify(panel.state.dailies), beforeLocked);
  click(root, "tf-dexpand-d1", cx);
  root = panel.render(cx);
  assert.equal(findById(root, "tf-dsubcheck-d1-s1"), null, "sub-items stay locked while RYA is pending");

  // The RYA card links to the Habitica website through the host browser.
  click(root, "tf-rya-web", cx);
  assert.deepEqual(cx.openedUrls, ["https://habitica.com/"]);

  // Toggling a candidate updates the UI, and stale ids are ignored.
  click(root, "tf-rya-check-r1", cx);
  assert.deepEqual(panel.ui.habitica.ryaChecked, { r1: true });
  toggleRyaCandidate(panel, "missing", cx);
  assert.deepEqual(panel.ui.habitica.ryaChecked, { r1: true });
  click(panel.render(cx), "tf-rya-check-r1", cx);
  assert.deepEqual(panel.ui.habitica.ryaChecked, {});
  click(panel.render(cx), "tf-rya-check-r1", cx);
  assert.deepEqual(panel.ui.habitica.ryaChecked, { r1: true });

  const since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-rya-confirm", cx);
  const summary = await waitSync(panel, since);
  assert.equal(summary.ok, true);
  assert.equal(summary.done, true);
  assert.equal(server.callsOf("bulkScore").length, 1);
  assert.deepEqual(server.callsOf("bulkScore")[0].args[0], [{ id: "r1", direction: "up" }]);
  assert.equal(server.callsOf("cron").length, 1);
  const methods = server.calls.map((c) => c.method);
  assert.ok(methods.indexOf("bulkScore") < methods.indexOf("cron"));
  assert.equal(panel.state.habitica.rya, null);
  assert.deepEqual(panel.ui.habitica.ryaChecked, {});
  const d1 = panel.state.dailies.find((d) => d.id === "d1");
  const d2 = panel.state.dailies.find((d) => d.id === "d2");
  assert.deepEqual(d1.doneDays, [YESTERDAY]);
  assert.equal(d1.habitica.snapshot.doneDay, TODAY);
  assert.equal(d1.habitica.snapshot.done, false);
  assert.deepEqual(d2.doneDays, [], "an unselected daily does not get yesterday's history");
  assert.equal(server.tasks.get("r1").completed, false);
  assert.equal(server.tasks.get("r2").completed, false);

  root = panel.render(cx);
  assert.equal(findById(root, "tf-rya"), null);
  assert.ok(findById(root, "tf-dcheck-d1"), "the daily unlocks after confirmation");
  assert.ok(findById(root, "tf-dsubcheck-d1-s1"), "sub-items unlock after confirmation");
  text = textOf(root);
  assert.match(text, /今日 0\/3/);
  assert.doesNotMatch(text, /待确认 \d/);
  const st = await saved();
  assert.equal(st.habitica.rya, null);
  assert.deepEqual(st.dailies.find((d) => d.id === "d1").doneDays, [YESTERDAY]);

  // The unlocked daily can be checked off again.
  click(root, "tf-dcheck-d1", cx);
  assert.deepEqual(d1.doneDays, [YESTERDAY, TODAY]);
  await cleanup();
});

test("rya: a failed bulk score keeps the card and ticked choice for a retry", async () => {
  const server = makeServer({ needsCron: true, tzOffset: TZ });
  server.add(remoteDaily("r1", "Read"));
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("rya-fail", {
    state: {
      dailies: [linkedDaily("d1", "r1", "Read")],
      habitica: habiticaMeta({
        rya: { needed: true, day: YESTERDAY, candidates: [{ id: "r1", text: "Read" }] },
      }),
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  let root = panel.render(cx);
  assert.equal(findById(root, "tf-dcheck-d1"), null);
  click(root, "tf-rya-check-r1", cx);
  assert.deepEqual(panel.ui.habitica.ryaChecked, { r1: true });

  let fail = true;
  server.setIntercept(({ method }) => {
    if (method === "bulkScore" && fail) {
      fail = false;
      return habiticaFailure("server", 500, "score down");
    }
    return null;
  });
  let since = panel.habiticaController.sync.finished;
  click(panel.render(cx), "tf-rya-confirm", cx);
  const first = await waitSync(panel, since);
  assert.equal(first.ok, false);
  assert.equal(first.error.kind, "server");
  assert.equal(server.callsOf("bulkScore").length, 1);
  assert.equal(server.callsOf("cron").length, 0);
  assert.deepEqual(panel.state.habitica.rya, {
    needed: true,
    day: YESTERDAY,
    candidates: [{ id: "r1", text: "Read" }],
  });
  assert.equal(panel.state.habitica.lastError.kind, "server");
  assert.deepEqual(panel.ui.habitica.ryaChecked, { r1: true });
  assert.equal(findById(panel.render(cx), "tf-dcheck-d1"), null);

  root = panel.render(cx);
  assert.ok(findById(root, "tf-rya"));
  assert.match(textOf(root), /Habitica 服务暂时出错，请稍后重试/);
  assert.match(textOf(root), /确认并开始新的一天/);

  // The retained selection is confirmed again without re-ticking it.
  since = panel.habiticaController.sync.finished;
  click(root, "tf-rya-confirm", cx);
  const second = await waitSync(panel, since);
  assert.equal(second.ok, true);
  assert.equal(server.callsOf("bulkScore").length, 2);
  assert.equal(server.callsOf("cron").length, 1);
  assert.equal(panel.state.habitica.rya, null);
  assert.deepEqual(panel.ui.habitica.ryaChecked, {});
  assert.deepEqual(panel.state.dailies.find((d) => d.id === "d1").doneDays, [YESTERDAY]);
  assert.ok(findById(panel.render(cx), "tf-dcheck-d1"));
  await cleanup();
});

test("rya: an empty pending day starts the day without scoring and respects the blocked window", async () => {
  const server = makeServer({ needsCron: true, tzOffset: TZ });
  server.add(remoteDaily("r1", "Optional", { yesterDaily: false }));
  const fetchImpl = fetchFor(server);
  const blockedUntil = Date.now() + 60000;
  const { panel, cx, cleanup } = await bootPanel("rya-empty", {
    state: {
      dailies: [],
      habitica: habiticaMeta({
        blockedUntil,
        rya: { needed: true, day: YESTERDAY, candidates: [] },
      }),
    },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl,
  });
  let root = panel.render(cx);
  assert.ok(findById(root, "tf-rya"));
  const text = textOf(root);
  assert.match(text, /昨天没有需要确认的到期每日任务/);
  assert.match(text, /开始新的一天/);
  assert.match(text, /触发了 Habitica 限流/);

  // A blocked window refuses to start the pass.
  const since = panel.habiticaController.sync.finished;
  click(root, "tf-rya-confirm", cx);
  await flush();
  assert.equal(panel.habiticaController.sync.finished, since);
  assert.equal(server.calls.length, 0);
  assert.equal(confirmRya(panel, cx), null);

  panel.state.habitica.blockedUntil = 0;
  root = panel.render(cx);
  click(root, "tf-rya-confirm", cx);
  const summary = await waitSync(panel, since);
  assert.equal(summary.ok, true);
  assert.equal(server.callsOf("bulkScore").length, 0);
  assert.equal(server.callsOf("cron").length, 1);
  assert.equal(server.user.needsCron, false);
  assert.equal(panel.state.habitica.rya, null);
  assert.deepEqual(panel.ui.habitica.ryaChecked, {});
  assert.equal(findById(panel.render(cx), "tf-rya"), null);
  await cleanup();
});

test("rya: the settings and RYA links open habitica.com and swallow host errors", async () => {
  const server = makeServer({ tzOffset: TZ });
  const fetchImpl = fetchFor(server);
  const { panel, cx, cleanup } = await bootPanel("rya-web-missing", {
    state: {
      dailies: [linkedDaily("d1", "r1", "Read", { doneDays: [] })],
      habitica: habiticaMeta({
        lastSyncAt: 0,
        rya: { needed: true, day: YESTERDAY, candidates: [] },
      }),
    },
    fetchImpl,
  });
  // Without credentials the card is hidden and the stale pending day does not
  // lock linked dailies or their checklist items.
  let root = panel.render(cx);
  assert.equal(findById(root, "tf-rya"), null);
  assert.ok(findById(root, "tf-dcheck-d1"));
  assert.doesNotMatch(textOf(root), /待确认/);
  click(root, "tf-dexpand-d1", cx);
  root = panel.render(cx);
  assert.ok(findById(root, "tf-dsubcheck-d1-s1"));
  click(root, "tf-dcheck-d1", cx);
  await panel.store.whenSaved();
  assert.deepEqual(panel.state.dailies.find((d) => d.id === "d1").doneDays, [TODAY]);
  click(panel.render(cx), "tf-settings", cx);
  root = panel.render(cx);
  assert.ok(findById(root, "tf-habitica-web"));
  assert.match(textOf(root), /打开 Habitica 网页/);
  click(root, "tf-habitica-web", cx);
  assert.deepEqual(cx.openedUrls, ["https://habitica.com/"]);
  cx.open_url = () => {
    throw new Error("no browser");
  };
  click(panel.render(cx), "tf-habitica-web", cx);
  assert.deepEqual(cx.openedUrls, ["https://habitica.com/"]);
  await cleanup();

  const connectedServer = makeServer({ tzOffset: TZ });
  const connectedFetch = fetchFor(connectedServer);
  const second = await bootPanel("rya-web-connected", {
    state: { habitica: habiticaMeta() },
    credentials: { userId: USER, apiToken: TOKEN },
    fetchImpl: connectedFetch,
  });
  click(second.panel.render(second.cx), "tf-settings", second.cx);
  const connectedRoot = second.panel.render(second.cx);
  assert.ok(findById(connectedRoot, "tf-habitica-web"));
  click(connectedRoot, "tf-habitica-web", second.cx);
  assert.deepEqual(second.cx.openedUrls, ["https://habitica.com/"]);
  await second.cleanup();
});
