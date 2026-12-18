// Direct tests for the importer and the merge decision rule: matching local
// tasks by text (including checklist pairing), importing remote tasks with
// subtasks, creating local tasks in batches, protocol failures and every
// three-way decision outcome.
import test from "node:test";
import assert from "node:assert/strict";
import { createImporter } from "../src/habitica/habitica-import.js";
import { decide } from "../src/habitica/habitica-decision.js";

const TODAY = "2026-12-18";
const NOW = 1000;

const counts = () => ({ created: 0, updated: 0, pulled: 0, linked: 0, imported: 0, unlinked: 0 });
const request = async (fn) => await fn();
const stopFor = (res) => {
  if (res && res.stop) return res.stop;
  if (res && res.ok === false) return res.error ?? "error";
  return null;
};

const makeFail = () => {
  const calls = [];
  const fail = (kind, status, message) => {
    calls.push({ kind, status, message });
    return "error";
  };
  return { fail, calls };
};

const repeat = () => ({
  freq: "daily",
  every: 1,
  days: [true, true, true, true, true, true, true],
  monthDay: 18,
});

const daily = (over = {}) => ({
  id: "d1",
  text: "Read",
  note: "",
  createdAt: 1,
  startDate: TODAY,
  paused: false,
  repeat: repeat(),
  doneDays: [],
  sub: [],
  subDoneDay: null,
  subDoneIds: [],
  ...over,
});

test("merge decision: none, converge, push, pull and conflict", () => {
  assert.equal(decide("a", "a", "a"), "none");
  assert.equal(decide("a", "a", "b"), "converge");
  assert.equal(decide("a", "b", "b"), "push");
  assert.equal(decide("b", "a", "b"), "pull");
  assert.equal(decide("a", "b", "c"), "conflict");
});

test("linkByText: pairs checklist subtasks, links dailies and labels merge errors", async () => {
  const labels = [];
  const merged = [];
  const state = {
    todos: [
      {
        id: "t1",
        text: "Buy milk",
        note: "",
        sub: [{ id: "s1", text: "2L", done: false }],
        done: false,
        createdAt: 1,
        doneAt: null,
      },
      { id: "t2", text: "Done task", note: "", sub: [], done: true, createdAt: 1, doneAt: 2 },
      { id: "t3", text: "  ", note: "", sub: [], done: false, createdAt: 1, doneAt: null },
      { id: "t4", text: "Claimed", note: "", sub: [], done: false, createdAt: 1, doneAt: null, habitica: { id: "old" } },
      { id: "t5", text: "Detached", note: "", sub: [], done: false, createdAt: 1, doneAt: null, habiticaDetached: true },
    ],
    dailies: [
      daily({ id: "d1", text: "Read" }),
      daily({ id: "d3", text: "Claimed daily", habitica: { id: "old" } }),
      daily({ id: "d4", text: "Detached daily", habiticaDetached: true }),
      daily({ id: "d5", text: "   " }),
      daily({ id: "d2", text: "Daily error" }),
    ],
  };
  const remoteTodos = new Map([
    ["rt_done", { _id: "rt_done", text: "Done task", notes: "", completed: true, checklist: [] }],
    ["rt1", { _id: "rt1", text: "Buy milk", notes: "n", completed: false, checklist: [{ id: "rc1", text: "2L", completed: false }, { id: "rc2", text: "Extra", completed: true }] }],
    ["rt_claimed", { _id: "rt_claimed", text: "Claimed", notes: "", completed: false, checklist: [] }],
  ]);
  const remoteDailys = new Map([
    ["rd1", { _id: "rd1", text: "Read", notes: "", completed: false, frequency: "daily", everyX: 1, startDate: "2026-12-18T00:00:00.000Z" }],
    ["rd2", { _id: "rd2", text: "Daily error", notes: "", completed: false, frequency: "daily", everyX: 1, startDate: "2026-12-18T00:00:00.000Z" }],
  ]);
  const c = counts();
  const imp = createImporter({
    state,
    client: {},
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail: () => "error",
    labelError: (task) => labels.push(task.id),
    counts: c,
    remoteTodos,
    remoteDailys,
    mergeTodo: async (todo) => {
      merged.push("todo:" + todo.id);
      return null;
    },
    mergeDaily: async (d) => {
      merged.push("daily:" + d.id);
      return d.id === "d2" ? "error" : null;
    },
  });
  const stop = await imp.linkByText(new Set(["rt_claimed"]), new Set());
  assert.equal(stop, "error");
  assert.equal(state.todos[0].habitica.id, "rt1");
  assert.equal(state.todos[0].habitica.syncedAt, 0);
  assert.equal(state.todos[0].sub[0].hid, "rc1");
  assert.deepEqual(state.todos[0].habitica.snapshot.subs, [
    { id: "s1", hid: "rc1", text: "2L", done: false },
  ]);
  assert.equal(state.todos[1].habitica.id, "rt_done");
  assert.equal(state.todos[2].habitica, undefined);
  assert.equal(state.todos[3].habitica.id, "old");
  assert.equal(state.todos[4].habitica, undefined);
  assert.equal(state.dailies[0].habitica.id, "rd1");
  assert.equal(state.dailies[1].habitica.id, "old");
  assert.equal(state.dailies[3].habitica, undefined);
  assert.equal(state.dailies[4].habitica.id, "rd2");
  assert.equal(c.linked, 4);
  assert.deepEqual(labels, ["d2"]);
  assert.deepEqual(merged, ["todo:t1", "todo:t2", "daily:d1", "daily:d2"]);
});

test("linkByText: chooses the done remote and stops on a todo merge error", async () => {
  const labels = [];
  const state = {
    todos: [
      { id: "t1", text: "Done fallback", note: "", sub: [], done: true, createdAt: 1, doneAt: 2 },
      { id: "t2", text: "Exploding", note: "", sub: [], done: false, createdAt: 1, doneAt: null },
    ],
    dailies: [],
  };
  const remoteTodos = new Map([
    ["r1", { _id: "r1", text: "Done fallback", notes: "", completed: false, checklist: [] }],
    ["r2", { _id: "r2", text: "Exploding", notes: "", completed: false, checklist: [] }],
  ]);
  const c = counts();
  const imp = createImporter({
    state,
    client: {},
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail: () => "error",
    labelError: (task) => labels.push(task.id),
    counts: c,
    remoteTodos,
    remoteDailys: new Map(),
    mergeTodo: async (todo) => (todo.id === "t2" ? "error" : null),
    mergeDaily: async () => null,
  });
  const stop = await imp.linkByText(new Set(), new Set());
  assert.equal(stop, "error");
  assert.equal(state.todos[0].habitica.id, "r1");
  assert.equal(state.todos[0].habitica.snapshot.done, false);
  assert.deepEqual(labels, ["t2"]);
  assert.equal(c.linked, 2);

  const state2 = {
    todos: [],
    dailies: [daily({ id: "d1", text: "Stop daily" })],
  };
  const imp2 = createImporter({
    state: state2,
    client: {},
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail: () => "error",
    labelError: () => {},
    counts: counts(),
    remoteTodos: new Map(),
    remoteDailys: new Map([["r1", { _id: "r1", text: "Stop daily", notes: "", completed: false, frequency: "daily", everyX: 1 }]]),
    mergeTodo: async () => null,
    mergeDaily: async () => "budget",
  });
  assert.equal(await imp2.linkByText(new Set(), new Set()), "budget");
});

test("importRemote: skips claimed, ignored, done, wrong types and empty text; imports subtasks", () => {
  const state = { todos: [], dailies: [] };
  const c = counts();
  const remoteTodos = new Map([
    ["claimed", { _id: "claimed", text: "Claimed", completed: false, checklist: [] }],
    ["ignored", { _id: "ignored", text: "Ignored", completed: false, checklist: [] }],
    ["done", { _id: "done", text: "Done", completed: true, checklist: [] }],
    ["habit", { _id: "habit", type: "habit", text: "Habit", completed: false, checklist: [] }],
    ["empty", { _id: "empty", text: "   ", completed: false, checklist: [] }],
    [
      "rt2",
      {
        _id: "rt2",
        type: "todo",
        text: " Remote ",
        notes: " note ",
        completed: false,
        createdAt: "2026-12-01T00:00:00.000Z",
        checklist: [
          { id: "c1", text: "first", completed: true },
          { id: "c2", text: "second", completed: false },
        ],
      },
    ],
    ["rt3", { _id: "rt3", text: "No date", completed: false, checklist: [] }],
  ]);
  const remoteDailys = new Map([
    [
      "rdone",
      {
        _id: "rdone",
        type: "daily",
        text: " Remote daily ",
        notes: " dn ",
        completed: true,
        frequency: "weekly",
        everyX: 2,
        startDate: "2026-12-18T00:00:00.000Z",
        repeat: { m: true, t: false },
      },
    ],
    ["rhabit", { _id: "rhabit", type: "habit", text: "Habit", completed: false }],
    ["rempty", { _id: "rempty", type: "daily", text: "  ", completed: false }],
    ["rplain", { _id: "rplain", text: "Plain daily", completed: false, frequency: "daily", everyX: 1 }],
  ]);
  const imp = createImporter({
    state,
    client: {},
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail: () => "error",
    labelError: () => {},
    counts: c,
    remoteTodos,
    remoteDailys,
    mergeTodo: async () => null,
    mergeDaily: async () => null,
  });
  imp.importRemote(new Set(["claimed"]), new Set(["ignored"]));
  assert.equal(c.imported, 4);
  assert.equal(state.todos.length, 2);
  const imported = state.todos.find((t) => t.text === "Remote");
  assert.equal(imported.note, "note");
  assert.equal(imported.sub.length, 2);
  assert.equal(imported.sub[0].hid, "c1");
  assert.equal(imported.sub[0].done, true);
  assert.equal(imported.habitica.snapshot.subs.length, 2);
  assert.equal(imported.habitica.snapshot.subs[1].id, imported.sub[1].id);
  assert.equal(imported.habitica.syncedAt, NOW);
  assert.equal(imported.createdAt, Date.parse("2026-12-01T00:00:00.000Z"));
  const noDate = state.todos.find((t) => t.text === "No date");
  assert.equal(noDate.createdAt, NOW);

  assert.equal(state.dailies.length, 2);
  const rd = state.dailies.find((d) => d.text === "Remote daily");
  assert.equal(rd.note, "dn");
  assert.equal(rd.repeat.freq, "weekly");
  assert.equal(rd.repeat.every, 2);
  assert.equal(rd.repeat.days[0], true);
  assert.equal(rd.repeat.days[1], false);
  assert.deepEqual(rd.doneDays, [TODAY]);
  assert.equal(rd.habitica.snapshot.done, true);
  assert.equal(rd.habitica.snapshot.doneDay, TODAY);
  const plain = state.dailies.find((d) => d.text === "Plain daily");
  assert.equal(plain.startDate, TODAY);
  assert.deepEqual(plain.doneDays, []);
});

test("createLocal: creates todos and dailies, maps checklist ids and scores done tasks", async () => {
  const state = {
    todos: [
      {
        id: "t1",
        text: "Todo A",
        note: "",
        sub: [{ id: "s1", text: "Sub A", done: false }],
        done: false,
        createdAt: 1,
        doneAt: null,
      },
      { id: "t2", text: "Todo Done", note: "", sub: [], done: true, createdAt: 1, doneAt: 2 },
    ],
    dailies: [
      daily({ id: "d1", text: "Daily A", doneDays: [TODAY] }),
      daily({ id: "d2", text: "Daily B", doneDays: [] }),
    ],
  };
  const scoreCalls = [];
  const client = {
    async createTasks(payload) {
      if (payload[0].type === "todo") {
        return {
          ok: true,
          data: [
            {
              _id: "rt1",
              text: "Todo A",
              notes: "N",
              completed: false,
              checklist: [{ id: "c1", text: "Sub A", completed: false }],
            },
            { id: "rt2", text: "Todo Done", notes: "", completed: true, checklist: [] },
          ],
        };
      }
      return {
        ok: true,
        data: [
          { id: "rd1", text: "Daily A", notes: "", completed: false, frequency: "daily", everyX: 1, startDate: "2026-12-18T00:00:00.000Z" },
          { id: "rd2", text: "Daily B", notes: "", completed: false, frequency: "daily", everyX: 1 },
        ],
      };
    },
    async scoreTask(id, dir) {
      scoreCalls.push([id, dir]);
      return { ok: true };
    },
  };
  const c = counts();
  const imp = createImporter({
    state,
    client,
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail: () => "error",
    labelError: () => {},
    counts: c,
    remoteTodos: new Map(),
    remoteDailys: new Map(),
    mergeTodo: async () => null,
    mergeDaily: async () => null,
  });
  assert.equal(await imp.createLocal(), null);
  assert.equal(c.created, 4);
  assert.equal(c.updated, 2);
  assert.equal(state.todos[0].habitica.id, "rt1");
  assert.equal(state.todos[0].habitica.snapshot.text, "Todo A");
  assert.equal(state.todos[0].habitica.snapshot.note, "N");
  assert.equal(state.todos[0].sub[0].hid, "c1");
  assert.equal(state.todos[1].habitica.id, "rt2");
  assert.equal(state.todos[1].habitica.snapshot.done, true);
  assert.equal(state.dailies[0].habitica.id, "rd1");
  assert.equal(state.dailies[0].habitica.snapshot.done, true);
  assert.equal(state.dailies[0].habitica.snapshot.doneDay, TODAY);
  assert.equal(state.dailies[1].habitica.id, "rd2");
  assert.equal(state.dailies[1].habitica.snapshot.done, false);
  assert.deepEqual(scoreCalls, [
    ["rt2", "up"],
    ["rd1", "up"],
  ]);
});

test("createLocal: accepts a single created object and reports protocol failures and stops", async () => {
  const singleState = {
    todos: [{ id: "t1", text: "One", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
    dailies: [],
  };
  const impSingle = createImporter({
    state: singleState,
    client: { async createTasks() { return { ok: true, data: { id: "r1", text: "One", notes: "", completed: false } }; } },
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail: () => "error",
    labelError: () => {},
    counts: counts(),
    remoteTodos: new Map(),
    remoteDailys: new Map(),
    mergeTodo: async () => null,
    mergeDaily: async () => null,
  });
  assert.equal(await impSingle.createLocal(), null);
  assert.equal(singleState.todos[0].habitica.id, "r1");

  const { fail, calls } = makeFail();
  const mismatchState = { todos: [], dailies: [daily({ id: "d1", text: "Daily" })] };
  const impMismatch = createImporter({
    state: mismatchState,
    client: { async createTasks() { return { ok: true, data: [] }; } },
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail,
    labelError: () => {},
    counts: counts(),
    remoteTodos: new Map(),
    remoteDailys: new Map(),
    mergeTodo: async () => null,
    mergeDaily: async () => null,
  });
  assert.equal(await impMismatch.createLocal(), "error");
  assert.equal(calls.at(-1).message, "created task count mismatch");

  const missingIdState = {
    todos: [{ id: "t1", text: "One", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
    dailies: [],
  };
  const impMissing = createImporter({
    state: missingIdState,
    client: { async createTasks() { return { ok: true, data: [{}] }; } },
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail,
    labelError: () => {},
    counts: counts(),
    remoteTodos: new Map(),
    remoteDailys: new Map(),
    mergeTodo: async () => null,
    mergeDaily: async () => null,
  });
  assert.equal(await impMissing.createLocal(), "error");
  assert.equal(calls.at(-1).message, "created task id missing");

  const incompleteState = {
    todos: [
      {
        id: "t1",
        text: "One",
        note: "",
        sub: [{ id: "s1", text: "Sub", done: false }],
        done: false,
        createdAt: 1,
        doneAt: null,
      },
    ],
    dailies: [],
  };
  const impIncomplete = createImporter({
    state: incompleteState,
    client: { async createTasks() { return { ok: true, data: [{ id: "r1", text: "One", notes: "", completed: false, checklist: [] }] }; } },
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail,
    labelError: () => {},
    counts: counts(),
    remoteTodos: new Map(),
    remoteDailys: new Map(),
    mergeTodo: async () => null,
    mergeDaily: async () => null,
  });
  assert.equal(await impIncomplete.createLocal(), "error");
  assert.equal(calls.at(-1).message, "created checklist incomplete");

  const stopState = {
    todos: [{ id: "t1", text: "One", note: "", sub: [], done: false, createdAt: 1, doneAt: null }],
    dailies: [],
  };
  const impStop = createImporter({
    state: stopState,
    client: { async createTasks() { return { stop: "budget" }; } },
    now: NOW,
    today: TODAY,
    tz: 0,
    request,
    stopFor,
    fail,
    labelError: () => {},
    counts: counts(),
    remoteTodos: new Map(),
    remoteDailys: new Map(),
    mergeTodo: async () => null,
    mergeDaily: async () => null,
  });
  assert.equal(await impStop.createLocal(), "budget");
});
