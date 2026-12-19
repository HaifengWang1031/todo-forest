// The sync engine against an in-memory Habitica: creation, pull, push,
// conflicts, remote deletions, matching/importing, tombstones, budget
// resumption, rate limits and stale-score recovery.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as resolveHook } from "./loader.mjs";
import { makeServer } from "./fake-habitica.mjs";

registerHooks({ resolve: resolveHook });
const { normalizeState } = await import("../src/core/store.js");
const { syncHabitica, MANUAL_BUDGET } = await import("../src/habitica/habitica-sync.js");
const SMALL_BUDGET = 8;

const NOW = new Date(2026, 11, 18, 10, 0, 0).getTime();
const TODAY = "2026-12-18";
const YESTERDAY = "2026-12-17";
const clone = (v) => JSON.parse(JSON.stringify(v));

function makeState(input) {
  return normalizeState(input, NOW);
}

const localTodo = (over = {}) => ({
  id: "t1",
  text: "Buy milk",
  note: "",
  sub: [],
  done: false,
  createdAt: 1,
  doneAt: null,
  ...over,
});

const localDaily = (over = {}) => ({
  id: "d1",
  text: "Read",
  note: "",
  createdAt: 1,
  startDate: TODAY,
  paused: false,
  repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 18 },
  doneDays: [],
  sub: [],
  subDoneDay: null,
  subDoneIds: [],
  ...over,
});

test("first sync creates remote tasks in batches, maps checklist ids and scores done ones", async () => {
  const server = makeServer({ tzOffset: -480 });
  const state = makeState({
    todos: [
      localTodo({
        id: "t1",
        text: "写周报",
        note: "周五前",
        sub: [
          { id: "s1", text: "收集数据", done: true },
          { id: "s2", text: "发给老板", done: false },
        ],
      }),
      localTodo({ id: "t2", text: "已完成的待办", done: true, doneAt: 3 }),
    ],
    dailies: [
      localDaily({
        id: "d1",
        text: "阅读文献",
        note: "30 分钟",
        startDate: "2026-12-17",
        repeat: { freq: "weekly", every: 1, days: [true, false, true, false, false, false, false], monthDay: 17 },
        doneDays: [TODAY],
      }),
    ],
  });
  assert.equal(state.habitica.timezoneOffset, null);
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: -480 });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.created, 3);
  assert.equal(res.updated, 2);
  assert.equal(res.linked, 0);
  assert.equal(server.callsOf("getUser").length, 1);
  assert.equal(state.habitica.lastSyncAt, NOW);
  assert.equal(state.habitica.lastError, null);
  assert.equal(state.habitica.timezoneOffset, -480);

  const todos = [...server.tasks.values()].filter((t) => t.type === "todo");
  assert.equal(todos.length, 2);
  const createdTodo = todos.find((t) => t.text === "写周报");
  assert.deepEqual(createdTodo.checklist.map((c) => [c.text, c.completed]), [
    ["收集数据", true],
    ["发给老板", false],
  ]);
  assert.equal(createdTodo.notes, "周五前");
  assert.equal(createdTodo.completed, false);
  const doneTodo = todos.find((t) => t.text === "已完成的待办");
  assert.equal(doneTodo.completed, true);

  const dailyRemote = [...server.tasks.values()].find((t) => t.type === "daily");
  assert.equal(dailyRemote.frequency, "weekly");
  assert.equal(dailyRemote.everyX, 1);
  assert.deepEqual(dailyRemote.repeat, { m: true, t: false, w: true, th: false, f: false, s: false, su: false });
  assert.equal(dailyRemote.startDate, "2026-12-16T16:00:00.000Z");
  assert.equal(dailyRemote.completed, true);

  const localT1 = state.todos.find((t) => t.id === "t1");
  assert.equal(localT1.habitica.id, createdTodo.id);
  assert.equal(localT1.sub[0].hid, createdTodo.checklist[0].id);
  assert.equal(localT1.sub[1].hid, createdTodo.checklist[1].id);
  assert.equal(localT1.habitica.snapshot.done, false);
  const localT2 = state.todos.find((t) => t.id === "t2");
  assert.equal(localT2.habitica.id, doneTodo.id);
  assert.equal(localT2.habitica.snapshot.done, true);
  const localD1 = state.dailies.find((d) => d.id === "d1");
  assert.equal(localD1.habitica.id, dailyRemote.id);
  assert.equal(localD1.habitica.snapshot.done, true);
  assert.equal(localD1.habitica.snapshot.doneDay, TODAY);
  assert.equal(localD1.habitica.snapshot.startDate, "2026-12-17");

  const creates = server.callsOf("createTasks");
  assert.equal(creates.length, 2);
  assert.equal(creates[0].args[0].length, 2);
  assert.equal(creates[1].args[0].length, 1);

  // A second pass with no changes writes nothing and fetches only.
  server.clearCalls();
  const again = await syncHabitica({ state, client: server.client, now: NOW + 60000, budget: SMALL_BUDGET });
  assert.equal(again.ok, true);
  assert.equal(again.done, true);
  assert.equal(again.created + again.updated + again.pulled, 0);
  assert.deepEqual(server.calls.map((c) => c.method), ["getUser", "getTasks", "getTasks", "getTasks"]);
});

test("remote edits are pulled into linked todos and dailies without writes", async () => {
  const server = makeServer();
  const state = makeState({
    todos: [localTodo({ id: "t1", text: "A", sub: [{ id: "s1", text: "sub", done: false }] })],
    dailies: [localDaily({ id: "d1", text: "D" })],
  });
  const first = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(first.ok, true);
  const localT = state.todos[0];
  const localD = state.dailies[0];
  const remoteT = server.tasks.get(localT.habitica.id);
  const remoteD = server.tasks.get(localD.habitica.id);

  remoteT.text = "A remote";
  remoteT.notes = "remote note";
  remoteT.completed = true;
  remoteT.dateCompleted = "2026-12-18T08:00:00.000Z";
  remoteT.checklist[0].text = "sub remote";
  remoteT.checklist[0].completed = true;
  remoteT.checklist.push({ id: "task_extra_chk", text: "remote sub", completed: false });
  remoteD.text = "D remote";
  remoteD.notes = "dn";
  remoteD.frequency = "monthly";
  remoteD.everyX = 2;
  remoteD.daysOfMonth = [5];
  remoteD.startDate = "2026-12-20T00:00:00.000Z";
  remoteD.completed = true;

  server.clearCalls();
  const res = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.updated, 0);
  assert.ok(res.pulled > 0);
  assert.deepEqual(server.calls.map((c) => c.method), ["getUser", "getTasks", "getTasks", "getTasks"]);

  assert.equal(localT.text, "A remote");
  assert.equal(localT.note, "remote note");
  assert.equal(localT.done, true);
  assert.equal(localT.doneAt, Date.parse("2026-12-18T08:00:00.000Z"));
  assert.equal(localT.sub[0].text, "sub remote");
  assert.equal(localT.sub[0].done, true);
  assert.equal(localT.sub.length, 2);
  assert.equal(localT.sub[1].hid, "task_extra_chk");
  assert.equal(localT.sub[1].text, "remote sub");
  assert.equal(localT.habitica.snapshot.text, "A remote");
  assert.equal(localT.habitica.snapshot.subs.length, 2);

  assert.equal(localD.text, "D remote");
  assert.equal(localD.note, "dn");
  assert.equal(localD.repeat.freq, "monthly");
  assert.equal(localD.repeat.every, 2);
  assert.equal(localD.repeat.monthDay, 5);
  assert.equal(localD.startDate, "2026-12-20");
  assert.deepEqual(localD.doneDays, [TODAY]);
  assert.equal(localD.habitica.snapshot.done, true);

  server.clearCalls();
  const again = await syncHabitica({ state, client: server.client, now: NOW + 2000, budget: SMALL_BUDGET });
  assert.equal(again.ok, true);
  assert.equal(again.pulled + again.updated, 0);
  assert.deepEqual(server.calls.map((c) => c.method), ["getUser", "getTasks", "getTasks", "getTasks"]);
});

test("local edits are pushed field by field, including checklist add, update and delete", async () => {
  const server = makeServer();
  const state = makeState({
    todos: [
      localTodo({
        id: "t1",
        text: "A",
        sub: [
          { id: "s1", text: "one", done: false },
          { id: "s2", text: "two", done: false },
        ],
      }),
    ],
    dailies: [localDaily({ id: "d1", text: "D" })],
  });
  await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  const localT = state.todos[0];
  const localD = state.dailies[0];
  const remoteT = server.tasks.get(localT.habitica.id);
  const remoteD = server.tasks.get(localD.habitica.id);
  const s1Hid = localT.sub[0].hid;
  const s2Hid = localT.sub[1].hid;

  localT.text = "A2";
  localT.note = "note2";
  localT.done = true;
  localT.doneAt = NOW;
  localT.sub[0].text = "one2";
  localT.sub[0].done = true;
  localT.sub = [localT.sub[0], { id: "s3", text: "three", done: false }];
  localD.text = "D2";
  localD.note = "dn2";
  localD.repeat = { freq: "weekly", every: 2, days: [false, true, true, false, false, false, false], monthDay: 18 };
  localD.startDate = "2026-12-19";
  localD.doneDays = [TODAY];

  server.clearCalls();
  const res = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.ok(res.updated >= 8);
  assert.ok(res.pulled === 0);

  assert.equal(remoteT.text, "A2");
  assert.equal(remoteT.notes, "note2");
  assert.equal(remoteT.completed, true);
  assert.equal(remoteT.checklist.length, 2);
  assert.equal(remoteT.checklist[0].id, s1Hid);
  assert.equal(remoteT.checklist[0].text, "one2");
  assert.equal(remoteT.checklist[0].completed, true);
  assert.equal(remoteT.checklist.some((c) => c.id === s2Hid), false);
  assert.equal(remoteT.checklist[1].text, "three");

  assert.equal(remoteD.text, "D2");
  assert.equal(remoteD.notes, "dn2");
  assert.equal(remoteD.frequency, "weekly");
  assert.equal(remoteD.everyX, 2);
  assert.deepEqual(remoteD.repeat, { m: false, t: true, w: true, th: false, f: false, s: false, su: false });
  assert.equal(remoteD.startDate, localDayIso("2026-12-19", 0));
  assert.equal(remoteD.completed, true);

  assert.equal(localT.habitica.snapshot.text, "A2");
  assert.equal(localT.habitica.snapshot.note, "note2");
  assert.equal(localT.habitica.snapshot.done, true);
  assert.equal(localT.sub[1].hid, remoteT.checklist[1].id);
  assert.equal(localT.habitica.snapshot.subs.length, 2);
  assert.equal(localD.habitica.snapshot.done, true);
  assert.equal(localD.habitica.snapshot.startDate, "2026-12-19");

  server.clearCalls();
  const again = await syncHabitica({ state, client: server.client, now: NOW + 2000, budget: SMALL_BUDGET });
  assert.equal(again.ok, true);
  assert.equal(again.updated + again.pulled, 0);
  assert.deepEqual(server.calls.map((c) => c.method), ["getUser", "getTasks", "getTasks", "getTasks"]);
});

function localDayIso(day, tz) {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) + tz * 60000).toISOString();
}

test("conflicts keep the local value while identical edits converge with no write", async () => {
  const server = makeServer();
  const state = makeState({
    todos: [localTodo({ id: "t1", text: "A", note: "N", sub: [{ id: "s1", text: "s", done: false }] })],
    dailies: [localDaily({ id: "d1", text: "D", note: "DN" })],
  });
  await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  const localT = state.todos[0];
  const localD = state.dailies[0];
  const remoteT = server.tasks.get(localT.habitica.id);
  const remoteD = server.tasks.get(localD.habitica.id);

  remoteT.text = "R-text";
  remoteT.notes = "same-new";
  remoteT.completed = true;
  remoteT.checklist[0].text = "remote-sub";
  remoteD.text = "R-daily";
  remoteD.notes = "dn-same";
  remoteD.frequency = "daily";
  remoteD.everyX = 3;
  remoteD.completed = true;

  localT.text = "L-text";
  localT.note = "same-new";
  localT.done = true;
  localT.doneAt = NOW;
  localT.sub[0].text = "local-sub";
  localD.text = "L-daily";
  localD.note = "dn-same";
  localD.repeat = { ...localD.repeat, every: 4 };
  localD.doneDays = [TODAY];

  server.clearCalls();
  const res = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(server.callsOf("scoreTask").length, 0, "both completed the task: converged");
  assert.deepEqual(
    server.callsOf("updateTask").map((c) => c.args[1]),
    [{ text: "L-text" }, { text: "L-daily" }, { frequency: "daily", everyX: 4, startDate: localDayIso(TODAY, 0) }],
  );
  assert.equal(server.callsOf("updateChecklistItem").length, 1);
  assert.deepEqual(server.callsOf("updateChecklistItem")[0].args[2], { text: "local-sub" });
  assert.equal(remoteT.text, "L-text");
  assert.equal(remoteT.notes, "same-new");
  assert.equal(remoteT.completed, true);
  assert.equal(remoteT.checklist[0].text, "local-sub");
  assert.equal(remoteD.text, "L-daily");
  assert.equal(remoteD.notes, "dn-same");
  assert.equal(remoteD.everyX, 4);
  assert.equal(localT.habitica.snapshot.note, "same-new");
  assert.equal(localT.habitica.snapshot.done, true);
  assert.equal(localT.habitica.snapshot.subs[0].text, "local-sub");
  assert.equal(localD.habitica.snapshot.note, "dn-same");
  assert.equal(localD.habitica.snapshot.done, true);
});

test("remote deletions unlink local tasks, clear checklist ids and skip archived completed todos", async () => {
  const server = makeServer();
  const state = makeState({
    todos: [
      localTodo({ id: "t1", text: "Open", sub: [{ id: "s1", text: "sub", done: false }] }),
      localTodo({ id: "t2", text: "Done long ago", done: true, doneAt: 2 }),
    ],
    dailies: [localDaily({ id: "d1", text: "Daily" })],
  });
  await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  const openTodo = state.todos.find((t) => t.id === "t1");
  const doneTodo = state.todos.find((t) => t.id === "t2");
  const openId = openTodo.habitica.id;
  const doneId = doneTodo.habitica.id;
  server.tasks.delete(openId);
  server.tasks.delete(doneId);
  const dailyId = state.dailies[0].habitica.id;
  server.tasks.delete(dailyId);

  server.clearCalls();
  const res = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.unlinked, 2);
  assert.equal(state.todos.length, 2);
  assert.equal("habitica" in openTodo, false);
  assert.equal(openTodo.habiticaDetached, true);
  assert.equal(openTodo.text, "Open");
  assert.equal("hid" in openTodo.sub[0], false);
  assert.equal("habitica" in state.dailies[0], false);
  assert.equal(state.dailies[0].habiticaDetached, true);
  assert.equal(state.dailies[0].text, "Daily");
  assert.equal(doneTodo.habitica.id, doneId, "an old completed todo keeps its link");
  const gets = server.callsOf("getTask").map((c) => c.args[0]);
  assert.deepEqual(gets, [openId], "only the open missing todo is checked by id");

  // A detached task is not uploaded again and never resurrects as new.
  server.clearCalls();
  const again = await syncHabitica({ state, client: server.client, now: NOW + 2000, budget: MANUAL_BUDGET });
  assert.equal(again.ok, true);
  assert.equal(again.created, 0);
  assert.equal(again.imported, 0);
  assert.equal(server.tasks.size, 0);
  assert.equal(server.callsOf("createTasks").length, 0);
  assert.equal("habitica" in openTodo, false);
});

test("unlinked tasks link by text, open remote tasks import, and tombstones stay ignored", async () => {
  const server = makeServer();
  const remoteTodo = server.add({
    id: "task_r1",
    type: "todo",
    text: "Buy milk",
    notes: "from remote",
    checklist: [],
  });
  server.add({ id: "task_r2", type: "todo", text: "Old done", completed: true, dateCompleted: "2026-12-01T00:00:00.000Z", checklist: [] });
  server.add({ id: "task_r3", type: "todo", text: "Deleted before", checklist: [] });
  const remoteRead = server.add({
    id: "task_r4",
    type: "daily",
    text: "Read",
    frequency: "weekly",
    everyX: 1,
    startDate: localDayIso("2026-12-17", 0),
    repeat: { m: true, t: false, w: true, th: false, f: false, s: false, su: false },
    completed: true,
    checklist: [],
  });
  server.add({
    id: "task_r5",
    type: "daily",
    text: "Gym",
    frequency: "daily",
    everyX: 1,
    startDate: localDayIso("2026-12-17", 0),
    completed: false,
    checklist: [],
  });
  server.add({ id: "task_r6", type: "habit", text: "Floss", checklist: [] });

  const state = makeState({
    todos: [localTodo({ id: "t1", text: "Buy milk", note: "local" })],
    dailies: [
      localDaily({
        id: "d1",
        text: "Read",
        startDate: "2026-12-17",
        repeat: { freq: "weekly", every: 1, days: [true, false, true, false, false, false, false], monthDay: 17 },
      }),
    ],
    habitica: { ignored: ["task_r3"] },
  });

  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.linked, 2);
  assert.equal(res.imported, 1);
  assert.equal(res.created, 0);
  assert.equal(server.callsOf("createTasks").length, 0);

  assert.deepEqual(state.todos.map((t) => t.text), ["Buy milk"]);
  assert.equal(state.todos[0].habitica.id, "task_r1");
  assert.equal(remoteTodo.notes, "local", "the matched local todo overwrote the remote note");
  assert.deepEqual(state.dailies.map((d) => d.text).sort(), ["Gym", "Read"]);
  const read = state.dailies.find((d) => d.text === "Read");
  assert.equal(read.habitica.id, "task_r4");
  assert.equal(remoteRead.completed, false, "the linked local daily unchecks the remote today completion");
  const gym = state.dailies.find((d) => d.text === "Gym");
  assert.equal(gym.habitica.id, "task_r5");
  assert.deepEqual(gym.doneDays, []);
  assert.equal(server.tasks.has("task_r2"), true);
  assert.equal(server.tasks.has("task_r3"), true, "tombstoned remote task is left untouched");
  assert.equal(server.tasks.has("task_r6"), true);
  assert.equal(state.todos.some((t) => t.text === "Old done"), false);
  assert.equal(state.dailies.some((d) => d.text === "Floss"), false);
  assert.deepEqual(state.habitica.ignored, ["task_r3"]);
});

test("a budget stop leaves a resumable snapshot and the next pass finishes", async () => {
  const server = makeServer();
  const state = makeState({ todos: [localTodo({ id: "t1", text: "A", note: "" })] });
  await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  const localT = state.todos[0];
  const remoteT = server.tasks.get(localT.habitica.id);
  localT.text = "A2";
  localT.note = "note2";

  server.clearCalls();
  // Profile + 3 list fetches + 1 update: the text is pushed, the note is left for later.
  const partial = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: 5 });
  assert.equal(partial.ok, true);
  assert.equal(partial.done, false);
  assert.equal(partial.requests, 5);
  assert.equal(partial.updated, 1);
  assert.equal(state.habitica.lastError, null);
  assert.equal(state.habitica.lastSyncAt, NOW + 1000);
  assert.equal(remoteT.text, "A2");
  assert.equal(remoteT.notes, "");
  assert.equal(localT.habitica.snapshot.text, "A2");
  assert.equal(localT.habitica.snapshot.note, "");
  assert.deepEqual(server.calls.map((c) => c.method), [
    "getUser",
    "getTasks",
    "getTasks",
    "getTasks",
    "updateTask",
  ]);

  server.clearCalls();
  const rest = await syncHabitica({ state, client: server.client, now: NOW + 2000, budget: SMALL_BUDGET });
  assert.equal(rest.ok, true);
  assert.equal(rest.done, true);
  assert.equal(rest.updated, 1);
  assert.deepEqual(server.callsOf("updateTask").map((c) => c.args[1]), [{ notes: "note2" }]);
  assert.equal(remoteT.notes, "note2");
  assert.equal(localT.habitica.snapshot.note, "note2");
});

test("budget exhaustion before any write reports work left and creates nothing", async () => {
  const server = makeServer();
  const state = makeState({ todos: [localTodo({ id: "t1", text: "A" }), localTodo({ id: "t2", text: "B" })] });
  server.clearCalls();
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: 3, timezoneOffset: 0 });
  assert.equal(res.ok, true);
  assert.equal(res.done, false);
  assert.equal(res.requests, 3);
  assert.equal(res.created, 0);
  assert.equal(state.todos.every((t) => !t.habitica), true);
  assert.equal(server.tasks.size, 0);
  const next = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: SMALL_BUDGET });
  assert.equal(next.ok, true);
  assert.equal(next.done, true);
  assert.equal(next.created, 2);
  assert.equal(server.tasks.size, 2);
});

test("a rate limit error blocks further passes until the retry window passes", async () => {
  const server = makeServer({ resetInMs: 9000 });
  const state = makeState({ todos: [localTodo({ id: "t1", text: "A" })] });
  server.setIntercept(({ method }) =>
    method === "createTasks"
      ? {
          ok: false,
          error: {
            kind: "rate-limit",
            status: 429,
            message: "Rate limited",
            retryAfterMs: 7000,
            rate: { limit: 30, remaining: 0, resetInMs: 9000 },
          },
        }
      : null,
  );
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(res.ok, false);
  assert.equal(res.done, false);
  assert.equal(res.error.kind, "rate-limit");
  assert.equal(res.blockedUntil, NOW + 9000, "the later of Retry-After and the reset window");
  assert.equal(state.habitica.blockedUntil, NOW + 9000);
  assert.equal(state.habitica.lastError.kind, "rate-limit");
  assert.equal(state.habitica.lastSyncAt, 0);
  assert.equal(state.todos[0].habitica, undefined);
  const callsAfter = server.calls.length;

  const blocked = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(blocked.ok, true);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.requests, 0);
  assert.equal(blocked.blockedUntil, NOW + 9000);
  assert.equal(server.calls.length, callsAfter);
  assert.equal(state.habitica.lastError.kind, "rate-limit");

  server.setIntercept(null);
  const retried = await syncHabitica({ state, client: server.client, now: NOW + 9000, budget: MANUAL_BUDGET });
  assert.equal(retried.ok, true);
  assert.equal(retried.done, true);
  assert.equal(retried.created, 1);
  assert.equal(state.habitica.blockedUntil, 0);
  assert.equal(state.habitica.lastError, null);
  assert.equal(state.habitica.lastSyncAt, NOW + 9000);
});

test("a low remaining count stops proactively and an auth error is recorded", async () => {
  let server = makeServer({ remaining: 1, resetInMs: 2500 });
  let state = makeState({ todos: [localTodo({ id: "t1", text: "A" })] });
  const low = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(low.ok, false);
  assert.equal(low.requests, 1);
  assert.equal(low.error.kind, "rate-limit");
  assert.equal(low.blockedUntil, NOW + 2500);
  assert.equal(state.habitica.lastError.kind, "rate-limit");

  server = makeServer();
  state = makeState({ todos: [localTodo({ id: "t1", text: "A" })] });
  server.setIntercept(({ method }) =>
    method === "getTasks"
      ? { ok: false, error: { kind: "auth", status: 401, message: "Invalid credentials", retryAfterMs: null, rate: { limit: null, remaining: null, resetInMs: null } } }
      : null,
  );
  const bad = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.kind, "auth");
  assert.equal(bad.requests, 2);
  assert.equal(bad.mutated, false);
  assert.equal(state.habitica.lastSyncAt, 0);
  assert.equal(state.habitica.lastError.kind, "auth");
  assert.equal(state.habitica.lastError.status, 401);
  assert.equal(state.habitica.lastError.at, NOW);

  server.setIntercept(null);
  const good = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(good.ok, true);
  assert.equal(good.mutated, true, "the successful pass created the local todo");
  assert.equal(state.habitica.lastError, null);
  assert.equal(state.habitica.lastSyncAt, NOW + 1000);
});

test("a read-phase network failure is marked clean and a write failure is marked mutated", async () => {
  const failure = {
    ok: false,
    error: {
      kind: "network",
      status: 0,
      message: "connect failed",
      retryAfterMs: null,
      rate: { limit: null, remaining: null, resetInMs: null },
    },
  };
  const server = makeServer();
  const state = makeState({ todos: [localTodo({ id: "t1", text: "A" })] });
  server.setIntercept(({ method }) => (method === "getTasks" ? failure : null));
  const offline = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(offline.ok, false);
  assert.equal(offline.error.kind, "network");
  assert.equal(offline.mutated, false, "nothing was written before the read failed");
  assert.equal(state.habitica.lastError.kind, "network");
  assert.equal(state.habitica.lastSyncAt, 0);

  server.setIntercept(({ method }) => (method === "createTasks" ? failure : null));
  const writeFail = await syncHabitica({
    state,
    client: server.client,
    now: NOW + 1000,
    budget: MANUAL_BUDGET,
    timezoneOffset: 0,
  });
  assert.equal(writeFail.ok, false);
  assert.equal(writeFail.error.kind, "network");
  assert.equal(writeFail.mutated, true, "the failed create was attempted");
});

test("the timezone offset comes from the user profile and is stored for later passes", async () => {
  const server = makeServer({ tzOffset: -480 });
  const state = makeState({
    dailies: [
      localDaily({
        id: "d1",
        text: "Read",
        startDate: "2026-12-17",
        repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 17 },
      }),
    ],
  });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(state.habitica.timezoneOffset, -480);
  assert.equal(server.callsOf("getUser").length, 1);
  const remoteDaily = [...server.tasks.values()][0];
  assert.equal(remoteDaily.startDate, "2026-12-16T16:00:00.000Z");
  assert.equal(state.dailies[0].habitica.snapshot.startDate, "2026-12-17");

  server.clearCalls();
  const again = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: SMALL_BUDGET });
  assert.equal(again.ok, true);
  assert.equal(server.callsOf("getUser").length, 1);
  assert.deepEqual(server.calls.map((c) => c.method), ["getUser", "getTasks", "getTasks", "getTasks"]);
});

test("a stale score response is verified with a fresh read instead of failing the pass", async () => {
  const server = makeServer();
  const state = makeState({ todos: [localTodo({ id: "t1", text: "A" })] });
  await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  const localT = state.todos[0];
  const remoteT = server.tasks.get(localT.habitica.id);
  localT.done = true;
  localT.doneAt = NOW + 1000;
  server.setIntercept(({ method, server: srv }) => {
    if (method === "scoreTask") {
      srv.tasks.get(remoteT.id).completed = true;
    }
    return null;
  });
  server.clearCalls();
  const res = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.error, null);
  assert.equal(state.habitica.lastError, null);
  assert.equal(localT.habitica.snapshot.done, true);
  assert.equal(remoteT.completed, true);
  const methods = server.calls.map((c) => c.method);
  assert.ok(methods.includes("scoreTask"));
  assert.ok(methods.indexOf("getTask") > methods.indexOf("scoreTask"));
});

test("a remote checklist deletion with local edits recreates the item, and stale links are cleared", async () => {
  const server = makeServer();
  const state = makeState({
    todos: [localTodo({ id: "t1", text: "A", sub: [{ id: "s1", text: "sub", done: false }] })],
  });
  await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  const localT = state.todos[0];
  const remoteT = server.tasks.get(localT.habitica.id);
  const oldHid = localT.sub[0].hid;
  remoteT.checklist = [];
  localT.sub[0].text = "sub edited";

  server.clearCalls();
  const res = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.updated, 1);
  assert.equal(server.callsOf("addChecklistItem").length, 1);
  assert.equal(remoteT.checklist.length, 1);
  assert.equal(remoteT.checklist[0].text, "sub edited");
  assert.notEqual(localT.sub[0].hid, oldHid);
  assert.equal(localT.sub[0].hid, remoteT.checklist[0].id);
  assert.equal(localT.habitica.snapshot.subs[0].hid, remoteT.checklist[0].id);

  // Without local edits, a remote deletion is pulled.
  remoteT.checklist = [];
  server.clearCalls();
  const pulled = await syncHabitica({ state, client: server.client, now: NOW + 2000, budget: MANUAL_BUDGET });
  assert.equal(pulled.ok, true);
  assert.equal(pulled.pulled, 1);
  assert.equal(localT.sub.length, 0);
  assert.equal(localT.habitica.snapshot.subs.length, 0);
});

test("a malformed create response is reported as a protocol error and leaves the task unlinked", async () => {
  const server = makeServer();
  const state = makeState({ todos: [localTodo({ id: "t1", text: "A" })] });
  server.setIntercept(({ method }) => (method === "createTasks" ? { ok: true, data: [], rate: { limit: 30, remaining: 29, resetInMs: 1000 } } : null));
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(res.ok, false);
  assert.equal(res.done, false);
  assert.equal(res.error.kind, "protocol");
  assert.equal(state.habitica.lastError.kind, "protocol");
  assert.equal(state.todos[0].habitica, undefined);
});

test("linking by text keeps checklist items that exist only on Habitica", async () => {
  const server = makeServer();
  const remote = server.add({
    id: "remote1",
    type: "todo",
    text: "写周报",
    checklist: [{ id: "chk_keep", text: "远端已有项", completed: false }],
  });
  const state = makeState({
    todos: [localTodo({ id: "t1", text: "写周报", sub: [{ id: "s1", text: "本地新增项", done: false }] })],
  });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(res.ok, true);
  assert.equal(server.callsOf("deleteChecklistItem").length, 0, "a remote-only item is not treated as a local deletion");
  const remoteChecklist = [...server.tasks.values()].find((t) => t.id === remote.id).checklist;
  const texts = remoteChecklist.map((c) => c.text).sort();
  assert.deepEqual(texts, ["本地新增项", "远端已有项"].sort());
  const todo = state.todos[0];
  assert.equal(todo.habitica.id, remote.id);
  const imported = todo.sub.find((s) => s.text === "远端已有项");
  assert.ok(imported, "the remote-only item is imported locally");
  assert.equal(imported.hid, "chk_keep");
  const added = todo.sub.find((s) => s.text === "本地新增项");
  assert.ok(added.hid);
  assert.ok(remoteChecklist.some((c) => c.id === added.hid));
});

test("a multi-day monthly rule on Habitica is left untouched", async () => {
  const server = makeServer();
  const remote = server.add({
    id: "d_remote",
    type: "daily",
    text: "读文献",
    frequency: "monthly",
    everyX: 1,
    daysOfMonth: [1, 15],
    weeksOfMonth: [],
    startDate: "2026-12-01T00:00:00.000Z",
  });
  const state = makeState({
    dailies: [
      localDaily({
        id: "d1",
        text: "读文献",
        startDate: "2026-12-18",
        repeat: { freq: "monthly", every: 1, days: [true, true, true, true, true, true, true], monthDay: 18 },
        habitica: {
          id: "d_remote",
          syncedAt: 1,
          snapshot: {
            text: "读文献",
            note: "",
            startDate: "2026-12-01",
            repeat: { freq: "monthly", every: 1, days: [true, true, true, true, true, true, true], monthDay: 1 },
            doneDay: null,
            done: false,
          },
        },
      }),
    ],
  });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(res.ok, true);
  assert.equal(server.callsOf("updateTask").length, 0);
  assert.deepEqual(server.tasks.get(remote.id).daysOfMonth, [1, 15]);
  assert.deepEqual(server.tasks.get(remote.id).weeksOfMonth, []);
});

test("the daily day comes from the Habitica timezone, not the machine", async () => {
  const server = makeServer({ tzOffset: -480 });
  const T = Date.UTC(2026, 11, 17, 17, 0, 0); // 01:00 on the 18th in UTC+8
  const state = makeState({
    dailies: [
      localDaily({
        id: "d1",
        text: "读文献",
        startDate: "2026-12-18",
        doneDays: ["2026-12-18"],
      }),
    ],
  });
  const res = await syncHabitica({ state, client: server.client, now: T, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  const daily = state.dailies[0];
  assert.equal(daily.habitica.snapshot.doneDay, "2026-12-18");
  const remote = [...server.tasks.values()].find((t) => t.type === "daily");
  assert.equal(remote.completed, true);
  assert.equal(remote.frequency, "daily");
  assert.equal(remote.everyX, 1);
});

test("a missing profile timezone is not stored and is asked for again next pass", async () => {
  const server = makeServer({ tzOffset: -480 });
  let served = false;
  server.setIntercept(({ method }) => {
    if (method === "getUser" && !served) {
      served = true;
      return { ok: true, data: {}, rate: { limit: 30, remaining: 29, resetInMs: 1000 } };
    }
    return null;
  });
  const state = makeState({});
  const first = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET });
  assert.equal(first.ok, true);
  assert.equal(state.habitica.timezoneOffset, null, "an invalid offset is not saved");
  const second = await syncHabitica({ state, client: server.client, now: NOW + 1000, budget: MANUAL_BUDGET });
  assert.equal(second.ok, true);
  assert.equal(state.habitica.timezoneOffset, -480);
  assert.equal(server.callsOf("getUser").length, 2);
  const third = await syncHabitica({ state, client: server.client, now: NOW + 2000, budget: MANUAL_BUDGET });
  assert.equal(third.ok, true);
  assert.equal(server.callsOf("getUser").length, 3, "each pass reads the profile for needsCron");
});

test("a merge failure while linking by text names the task in the error message", async () => {
  const server = makeServer();
  server.add({ id: "remote1", type: "todo", text: "同名待办", notes: "" });
  server.setIntercept(({ method }) =>
    method === "updateTask"
      ? { ok: false, error: { kind: "server", status: 500, message: "boom", retryAfterMs: null } }
      : null,
  );
  const state = makeState({
    todos: [localTodo({ id: "t1", text: "同名待办", note: "本地备注" })],
  });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET, timezoneOffset: 0 });
  assert.equal(res.ok, false);
  assert.equal(res.done, false);
  assert.equal(res.error.kind, "server");
  assert.equal(res.mutated, true);
  assert.match(res.error.message, /^同名待办: boom$/);
  assert.match(state.habitica.lastError.message, /^同名待办: boom$/);
});

test("a pass asked to stop halts at the next request boundary without marking the sync time", async () => {
  const server = makeServer();
  const state = makeState({ todos: [localTodo({ id: "t1", text: "A" })] });
  let checks = 0;
  const res = await syncHabitica({
    state,
    client: server.client,
    now: NOW,
    budget: MANUAL_BUDGET,
    timezoneOffset: 0,
    shouldStop: () => ++checks > 1,
  });
  assert.equal(res.ok, true);
  assert.equal(res.done, false);
  assert.equal(res.cancelled, true);
  assert.equal(res.requests, 1);
  assert.equal(res.error, null);
  assert.equal(state.habitica.lastSyncAt, 0);
  assert.equal(state.habitica.lastError, null);
  assert.equal(state.todos[0].habitica, undefined);
  assert.deepEqual(server.calls.map((c) => c.method), ["getUser"]);
});

const ryaRepeat = { m: true, t: true, w: true, th: true, f: true, s: true, su: true };

const remoteDailyRaw = (over = {}) => ({
  id: "r1",
  type: "daily",
  text: "Read",
  notes: "",
  frequency: "daily",
  everyX: 1,
  startDate: localDayIso("2026-12-10", 0),
  repeat: { ...ryaRepeat },
  daysOfMonth: [],
  weeksOfMonth: [],
  yesterDaily: true,
  completed: false,
  checklist: [],
  ...over,
});

const linkedDailyTask = (id, remoteId, { text = "Read", ...over } = {}) =>
  localDaily({
    id,
    text,
    startDate: "2026-12-10",
    doneDays: [TODAY],
    habitica: {
      id: remoteId,
      syncedAt: 1,
      snapshot: {
        text,
        note: "",
        startDate: "2026-12-10",
        repeat: { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: 10 },
        doneDay: TODAY,
        done: true,
      },
    },
    ...over,
  });

test("needsCron keeps dailies pending and isolated while todos still sync", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r1", text: "Read" }));
  server.add(remoteDailyRaw({ id: "r2", text: "Gym" }));
  server.add({ id: "r_todo", type: "todo", text: "Remote todo", notes: "", checklist: [] });
  const state = makeState({
    todos: [localTodo({ id: "t_local", text: "Local todo" })],
    dailies: [
      linkedDailyTask("d1", "r1"),
      localDaily({ id: "d_local", text: "New daily", startDate: TODAY }),
    ],
  });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.created, 1);
  assert.equal(res.imported, 1);
  assert.equal(res.mutated, true);
  assert.deepEqual(state.habitica.rya, {
    needed: true,
    day: YESTERDAY,
    candidates: [
      { id: "r1", text: "Read" },
      { id: "r2", text: "Gym" },
    ],
  });
  assert.equal(state.habitica.lastSyncAt, NOW);
  assert.equal(state.habitica.lastError, null);

  const d1 = state.dailies.find((d) => d.id === "d1");
  assert.deepEqual(d1.doneDays, [], "today's polluted completion is removed");
  assert.equal(d1.habitica.snapshot.doneDay, YESTERDAY);
  assert.equal(d1.habitica.snapshot.done, false);
  assert.equal(d1.habitica.snapshot.text, "Read");
  assert.equal(state.dailies.some((d) => d.text === "Gym"), false, "remote dailies are not imported yet");
  assert.equal(state.dailies.some((d) => d.text === "New daily" && d.habitica), false, "local dailies are not created yet");
  assert.equal([...server.tasks.values()].some((t) => t.text === "New daily"), false);
  assert.deepEqual(state.todos.map((t) => t.text).sort(), ["Local todo", "Remote todo"]);
  assert.equal(server.callsOf("cron").length, 0);
  assert.equal(server.callsOf("bulkScore").length, 0);
  assert.equal(server.callsOf("scoreTask").length, 0);
  assert.equal(server.callsOf("updateTask").length, 0);
  const creates = server.callsOf("createTasks");
  assert.equal(creates.length, 1);
  assert.equal(creates[0].args[0].length, 1);
  assert.equal(creates[0].args[0][0].type, "todo");
});

test("no RYA candidates runs cron automatically and keeps yesterday in history", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r1", completed: true }));
  const state = makeState({ dailies: [linkedDailyTask("d1", "r1")] });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.mutated, true);
  assert.deepEqual(server.calls.map((c) => c.method), [
    "getUser",
    "getTasks",
    "getTasks",
    "getTasks",
    "cron",
    "getTasks",
    "getTasks",
    "getTasks",
  ]);
  assert.equal(server.callsOf("bulkScore").length, 0);
  assert.equal(server.callsOf("scoreTask").length, 0);
  assert.equal(state.habitica.rya, null);
  assert.equal(state.habitica.lastSyncAt, NOW);
  assert.equal(server.user.needsCron, false);
  const daily = state.dailies.find((d) => d.id === "d1");
  assert.deepEqual(daily.doneDays, [YESTERDAY], "the already completed pending day stays in history");
  assert.equal(daily.habitica.snapshot.doneDay, TODAY);
  assert.equal(daily.habitica.snapshot.done, false);
  assert.equal(server.tasks.get("r1").completed, false);
});

test("completed RYA dailies that were not due or opted out never pollute local history", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r_due", completed: true }));
  server.add(remoteDailyRaw({ id: "r_future", completed: true, startDate: localDayIso(TODAY, 0) }));
  server.add(remoteDailyRaw({ id: "r_optout", completed: true, yesterDaily: false }));
  server.add(remoteDailyRaw({ id: "r_odd", completed: true, everyX: 2 }));
  const state = makeState({
    dailies: [
      linkedDailyTask("d_due", "r_due"),
      linkedDailyTask("d_future", "r_future"),
      linkedDailyTask("d_optout", "r_optout"),
      linkedDailyTask("d_odd", "r_odd"),
    ],
  });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(server.callsOf("cron").length, 1);
  assert.equal(state.habitica.rya, null);
  assert.deepEqual(state.dailies.find((d) => d.id === "d_due").doneDays, [YESTERDAY]);
  for (const id of ["d_future", "d_optout", "d_odd"]) {
    const daily = state.dailies.find((d) => d.id === id);
    assert.deepEqual(daily.doneDays, [], id + " keeps no pending-day history");
    assert.equal(daily.habitica.snapshot.done, false);
  }
});

test("a failed automatic cron stays pending and confirm with no selection retries it", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r1", text: "Optional", yesterDaily: false }));
  const state = makeState({});
  let failCron = true;
  server.setIntercept(({ method }) => {
    if (method === "cron" && failCron) {
      failCron = false;
      return { ok: false, error: { kind: "server", status: 500, message: "down", retryAfterMs: null, rate: null } };
    }
    return null;
  });
  const res = await syncHabitica({ state, client: server.client, now: NOW, budget: MANUAL_BUDGET });
  assert.equal(res.ok, false);
  assert.equal(res.done, false);
  assert.equal(res.mutated, true);
  assert.equal(res.error.kind, "server");
  assert.equal(server.callsOf("cron").length, 1);
  assert.deepEqual(state.habitica.rya, { needed: true, day: YESTERDAY, candidates: [] });
  assert.equal(state.habitica.lastSyncAt, 0);
  assert.equal(state.habitica.lastError.kind, "server");

  server.clearCalls();
  const retry = await syncHabitica({
    state,
    client: server.client,
    now: NOW + 1000,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: null },
  });
  assert.equal(retry.ok, true);
  assert.equal(retry.done, true);
  assert.equal(retry.mutated, true);
  assert.equal(server.callsOf("bulkScore").length, 0);
  assert.equal(server.callsOf("cron").length, 1);
  assert.deepEqual(server.calls.map((c) => c.method), [
    "getUser",
    "getTasks",
    "getTasks",
    "getTasks",
    "cron",
    "getTasks",
    "getTasks",
    "getTasks",
  ]);
  assert.equal(state.habitica.rya, null);
  assert.equal(state.habitica.lastError, null);
  assert.equal(state.habitica.lastSyncAt, NOW + 1000);
  assert.equal(state.dailies.length, 1, "the remote daily imports after the cron settles");
  assert.deepEqual(state.dailies[0].doneDays, []);
});

test("confirm scores only checked candidates, runs cron and refreshes tasks", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r1", text: "Read1" }));
  server.add(remoteDailyRaw({ id: "r2", text: "Read2" }));
  server.add(remoteDailyRaw({ id: "r3", text: "Meditate" }));
  const state = makeState({
    dailies: [linkedDailyTask("d1", "r1", { text: "Read1" }), linkedDailyTask("d2", "r2", { text: "Read2" })],
  });
  const res = await syncHabitica({
    state,
    client: server.client,
    now: NOW,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: ["r1", "r3", "stale"] },
  });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.mutated, true);
  assert.equal(res.imported, 1);
  assert.deepEqual(server.calls.map((c) => c.method), [
    "getUser",
    "getTasks",
    "getTasks",
    "getTasks",
    "bulkScore",
    "cron",
    "getTasks",
    "getTasks",
    "getTasks",
  ]);
  const scored = server.callsOf("bulkScore");
  assert.equal(scored.length, 1);
  assert.deepEqual(scored[0].args[0], [
    { id: "r1", direction: "up" },
    { id: "r3", direction: "up" },
  ]);
  assert.equal(server.callsOf("cron").length, 1);
  assert.equal(state.habitica.rya, null);
  assert.equal(state.habitica.lastSyncAt, NOW);
  const d1 = state.dailies.find((d) => d.id === "d1");
  const d2 = state.dailies.find((d) => d.id === "d2");
  const r3 = state.dailies.find((d) => d.text === "Meditate");
  assert.deepEqual(d1.doneDays, [YESTERDAY]);
  assert.deepEqual(d2.doneDays, []);
  assert.deepEqual(r3.doneDays, [YESTERDAY], "a newly imported scored daily keeps the pending day");
  for (const d of [d1, d2, r3]) {
    assert.equal(d.habitica.snapshot.doneDay, TODAY);
    assert.equal(d.habitica.snapshot.done, false);
  }
  for (const id of ["r1", "r2", "r3"]) assert.equal(server.tasks.get(id).completed, false);
});

test("confirm with only stale ids starts the day without scoring", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r1" }));
  const state = makeState({ dailies: [linkedDailyTask("d1", "r1")] });
  const res = await syncHabitica({
    state,
    client: server.client,
    now: NOW,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: ["stale"] },
  });
  assert.equal(res.ok, true);
  assert.equal(res.done, true);
  assert.equal(res.mutated, true);
  assert.equal(server.callsOf("bulkScore").length, 0);
  assert.equal(server.callsOf("cron").length, 1);
  assert.equal(state.habitica.rya, null);
  const daily = state.dailies.find((d) => d.id === "d1");
  assert.deepEqual(daily.doneDays, []);
  assert.equal(daily.habitica.snapshot.doneDay, TODAY);
  assert.equal(daily.habitica.snapshot.done, false);
});

test("a failed bulk score keeps the pending list and can be confirmed again", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r1" }));
  const state = makeState({ dailies: [linkedDailyTask("d1", "r1")] });
  let fail = true;
  server.setIntercept(({ method }) => {
    if (method === "bulkScore" && fail) {
      fail = false;
      return { ok: false, error: { kind: "server", status: 500, message: "score down", retryAfterMs: null, rate: null } };
    }
    return null;
  });
  const first = await syncHabitica({
    state,
    client: server.client,
    now: NOW,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: ["r1"] },
  });
  assert.equal(first.ok, false);
  assert.equal(first.mutated, true);
  assert.equal(first.error.kind, "server");
  assert.equal(server.callsOf("cron").length, 0);
  assert.deepEqual(state.habitica.rya, {
    needed: true,
    day: YESTERDAY,
    candidates: [{ id: "r1", text: "Read" }],
  });
  assert.equal(state.habitica.lastSyncAt, 0);
  const daily = state.dailies.find((d) => d.id === "d1");
  assert.deepEqual(daily.doneDays, []);
  assert.equal(daily.habitica.snapshot.doneDay, YESTERDAY);
  assert.equal(daily.habitica.snapshot.done, false);

  server.clearCalls();
  const second = await syncHabitica({
    state,
    client: server.client,
    now: NOW + 1000,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: ["r1"] },
  });
  assert.equal(second.ok, true);
  assert.equal(server.callsOf("bulkScore").length, 1);
  assert.equal(server.callsOf("cron").length, 1);
  assert.equal(state.habitica.rya, null);
  assert.deepEqual(daily.doneDays, [YESTERDAY]);
  assert.equal(daily.habitica.snapshot.doneDay, TODAY);
});

test("a failed cron after bulk score keeps the remaining candidates for retry", async () => {
  const server = makeServer({ needsCron: true });
  server.add(remoteDailyRaw({ id: "r1" }));
  const state = makeState({ dailies: [linkedDailyTask("d1", "r1")] });
  let failCron = true;
  server.setIntercept(({ method }) => {
    if (method === "cron" && failCron) {
      failCron = false;
      return { ok: false, error: { kind: "server", status: 500, message: "cron down", retryAfterMs: null, rate: null } };
    }
    return null;
  });
  const first = await syncHabitica({
    state,
    client: server.client,
    now: NOW,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: ["r1"] },
  });
  assert.equal(first.ok, false);
  assert.equal(first.mutated, true);
  assert.equal(server.callsOf("bulkScore").length, 1);
  assert.equal(server.callsOf("cron").length, 1);
  assert.deepEqual(state.habitica.rya, { needed: true, day: YESTERDAY, candidates: [] });
  const daily = state.dailies.find((d) => d.id === "d1");
  assert.deepEqual(daily.doneDays, [YESTERDAY]);
  assert.equal(daily.habitica.snapshot.doneDay, YESTERDAY);
  assert.equal(daily.habitica.snapshot.done, true);
  assert.equal(server.tasks.get("r1").completed, true);

  server.clearCalls();
  const second = await syncHabitica({
    state,
    client: server.client,
    now: NOW + 1000,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: [] },
  });
  assert.equal(second.ok, true);
  assert.equal(server.callsOf("bulkScore").length, 0);
  assert.equal(server.callsOf("cron").length, 1);
  assert.equal(state.habitica.rya, null);
  assert.deepEqual(daily.doneDays, [YESTERDAY]);
  assert.equal(daily.habitica.snapshot.doneDay, TODAY);
  assert.equal(daily.habitica.snapshot.done, false);
  assert.equal(server.tasks.get("r1").completed, false);
});

test("a normal pass clears stale RYA state and heals a polluted today from old data", async () => {
  const server = makeServer({ needsCron: false });
  server.add(remoteDailyRaw({ id: "r1", completed: false }));
  const state = makeState({
    dailies: [linkedDailyTask("d1", "r1")],
    habitica: {
      lastSyncAt: 10,
      rya: { needed: true, day: YESTERDAY, candidates: [{ id: "r1", text: "Read" }] },
    },
  });
  const res = await syncHabitica({
    state,
    client: server.client,
    now: NOW,
    budget: MANUAL_BUDGET,
    ryaConfirm: { checked: ["r1"] },
  });
  assert.equal(res.ok, true);
  assert.equal(server.callsOf("bulkScore").length, 0);
  assert.equal(server.callsOf("cron").length, 0);
  assert.equal(state.habitica.rya, null);
  const daily = state.dailies.find((d) => d.id === "d1");
  assert.deepEqual(daily.doneDays, [], "the remote unchecked state pulls today's pollution away");
  assert.equal(daily.habitica.snapshot.doneDay, TODAY);
  assert.equal(daily.habitica.snapshot.done, false);
});

test("the profile's dayStart selects the pending day used for RYA candidates", async () => {
  const now = Date.UTC(2026, 11, 18, 19, 0); // 03:00 on the 19th at UTC+8
  const server = makeServer({ needsCron: true, tzOffset: -480 });
  server.user.preferences.dayStart = 4;
  server.add(remoteDailyRaw({ id: "r1", startDate: localDayIso("2026-12-11", -480), everyX: 2 }));
  const state = makeState({});
  const res = await syncHabitica({ state, client: server.client, now, budget: MANUAL_BUDGET });
  assert.equal(res.ok, true);
  assert.equal(state.habitica.timezoneOffset, -480);
  assert.deepEqual(state.habitica.rya, {
    needed: true,
    day: YESTERDAY,
    candidates: [{ id: "r1", text: "Read" }],
  });
  assert.equal(server.callsOf("cron").length, 0);
});
