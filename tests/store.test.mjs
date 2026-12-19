// Persistence tests: state sanitising, migration, session folding, backups,
// and what happens when the file is changed underneath us or cannot be written.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs/promises";
import * as path from "path";
import { registerHooks } from "node:module";
import { resolve as resolveHook } from "./loader.mjs";
import { resetMock, tempHome } from "./helpers.mjs";

registerHooks({ resolve: resolveHook });
const {
  STATE_VERSION,
  SESSION_DETAIL_DAYS,
  BACKUP_KEEP,
  defaultState,
  migrateState,
  normalizeState,
  pruneSessions,
  createStore,
} = await import("../src/core/store.js");
const { statePath, backupDir } = await import("../src/core/paths.js");

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const todo = (text, extra = {}) => ({ id: "t_" + text, text, note: "", sub: [], done: false, createdAt: 1, doneAt: null, ...extra });
const read = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const namesIn = async (dir, prefix) => (await fs.readdir(dir)).filter((n) => n.startsWith(prefix)).sort();

test("normalizeState fills defaults and stamps the current version", () => {
  for (const raw of [null, undefined, 5, "x", [], {}]) {
    const st = normalizeState(raw, at(2026, 12, 17));
    assert.deepEqual(st, defaultState());
    assert.equal(st.version, STATE_VERSION);
    assert.equal(STATE_VERSION, 3);
  }
});

test("v1 weekly routines migrate to dailies without carrying the weekly check", () => {
  const st = normalizeState(
    { version: 1, routines: [{ id: "r1", text: "每周健身", createdAt: at(2026, 12, 1), doneWeek: "2026-12-14" }] },
    at(2026, 12, 17),
  );
  assert.equal(st.dailies.length, 1);
  assert.equal(st.dailies[0].text, "每周健身");
  assert.deepEqual(st.dailies[0].doneDays, []);
  assert.equal(st.dailies[0].startDate, "2026-12-01");
  assert.equal(st.dailies[0].repeat.freq, "daily");
  assert.equal("routines" in st, false);
  const both = normalizeState({ routines: [{ text: "old" }], dailies: [{ text: "new" }] }, at(2026, 12, 17));
  assert.deepEqual(both.dailies.map((d) => d.text), ["new"]);
  assert.deepEqual(migrateState(null), {});
  assert.deepEqual(migrateState({ routines: [1] }), { dailies: [1] });
});

test("v3 keeps valid Habitica links and sanitises sync bookkeeping", () => {
  const snap = { text: "同步", note: "n", done: false, subs: [{ id: "s1", hid: "chk_1", text: "子项", done: true }] };
  const dailySnap = {
    text: "每日",
    note: "",
    startDate: "2026-12-17",
    repeat: { freq: "weekly", every: 2, days: [true, false, true, false, false, false, false], monthDay: 17 },
    doneDay: "2026-12-18",
    done: true,
  };
  const st = normalizeState(
    {
      version: 2,
      todos: [
        todo("同步", {
          sub: [{ id: "s1", hid: "chk_1", text: "子项", done: true }],
          habitica: { id: "task_1", syncedAt: 100, snapshot: snap },
        }),
        todo("坏链接", { habitica: { id: "bad id", snapshot: snap } }),
        todo("旧快照", { habitica: { id: "task_2", snapshot: { note: "no text" } } }),
        todo("仅本地", { habiticaDetached: true }),
      ],
      dailies: [
        {
          id: "d1",
          text: "每日",
          note: "",
          createdAt: 1,
          startDate: "2026-12-17",
          repeat: { freq: "weekly", every: 2, days: [true, false, true, false, false, false, false], monthDay: 17 },
          doneDays: ["2026-12-18"],
          habitica: { id: "task_3", syncedAt: 50, snapshot: dailySnap },
        },
        {
          id: "d2",
          text: "坏每日",
          note: "",
          createdAt: 1,
          startDate: "2026-12-17",
          habitica: { id: "task_4", snapshot: { text: "x", startDate: "bad" } },
        },
      ],
      habitica: {
        lastSyncAt: 500,
        blockedUntil: 900,
        timezoneOffset: "-480",
        lastError: { kind: "rate-limit", status: 429, message: "slow", at: 400 },
        ignored: ["task_gone", "task_gone", "bad id", "task_gone2"],
        junk: true,
      },
    },
    at(2026, 12, 18),
  );
  assert.equal(st.version, 3, "a v2 state is upgraded to v3");
  const linked = st.todos.find((t) => t.text === "同步");
  assert.equal(linked.habitica.id, "task_1");
  assert.equal(linked.habitica.syncedAt, 100);
  assert.deepEqual(linked.habitica.snapshot, snap);
  assert.equal(linked.sub[0].hid, "chk_1");
  assert.equal("habitica" in st.todos.find((t) => t.text === "坏链接"), false);
  assert.equal("habitica" in st.todos.find((t) => t.text === "旧快照"), false);
  assert.equal(st.todos.find((t) => t.text === "仅本地").habiticaDetached, true);
  const linkedDaily = st.dailies.find((d) => d.text === "每日");
  assert.equal(linkedDaily.habitica.id, "task_3");
  assert.equal(linkedDaily.habitica.snapshot.doneDay, "2026-12-18");
  assert.equal("habitica" in st.dailies.find((d) => d.text === "坏每日"), false);
  assert.deepEqual(st.habitica, {
    lastSyncAt: 500,
    lastError: { kind: "rate-limit", status: 429, message: "slow", at: 400 },
    blockedUntil: 900,
    timezoneOffset: -480,
    ignored: ["task_gone", "task_gone2"],
    rya: null,
  });
});

test("normalizeState sanitises every field", () => {
  const now = at(2026, 12, 17, 12);
  const st = normalizeState(
    {
      version: 99,
      settings: { mode: "weird", sound: false, lastMinutes: 999, lang: "fr", hideNotDue: true, extra: 1 },
      active: { kind: "nap" },
      pendingTodoId: 7,
      todos: [{ text: "  buy   milk ", note: "n".repeat(500), sub: [{ text: "a" }], done: 1, createdAt: "x" }, { text: "   " }, null],
      dailies: [
        {
          text: "read",
          createdAt: 0,
          startDate: "bad",
          repeat: { freq: "weekly", every: 0, days: [true, false] },
          paused: "yes",
          doneDays: ["2026-12-16", "2026-12-16", "nope", 5],
          sub: [{ id: "a", text: "x" }],
          subDoneDay: "2026-12-16",
          subDoneIds: ["a", "ghost"],
        },
      ],
      sessions: [{ kind: "focus", date: "2026-12-17", result: "grown", minutes: 25 }, { kind: "break", date: "2026-12-17" }, null],
      archive: [{ month: "2026-11", grown: 2, withered: -1, minutes: "50" }, { month: "nope" }],
      streak: { current: -3, longest: "4", lastDay: 12 },
      totals: { trees: "9", withered: null, minutes: 1.6 },
    },
    now,
  );
  assert.deepEqual(st.settings, { mode: "manual", sound: false, lastMinutes: 180, lang: "zh", hideNotDue: true, syncPeriodHours: 24, species: "oak" });
  assert.equal(st.active, null);
  assert.equal(st.pendingTodoId, null);
  assert.equal(st.todos.length, 1);
  assert.equal(st.todos[0].text, "buy milk");
  assert.equal(st.todos[0].note.length, 200);
  assert.deepEqual(st.todos[0].sub.map((s) => s.text), ["a"]);
  assert.equal(st.todos[0].done, true);
  assert.equal(st.todos[0].createdAt, 0);
  const d = st.dailies[0];
  assert.equal(d.startDate, "2026-12-17");
  assert.equal(d.paused, false);
  assert.equal(d.repeat.freq, "weekly");
  assert.equal(d.repeat.every, 1);
  assert.deepEqual(d.repeat.days, [true, true, true, true, true, true, true]);
  assert.deepEqual(d.doneDays, ["2026-12-16"]);
  assert.deepEqual(d.subDoneIds, ["a"]);
  assert.equal(st.sessions.length, 1);
  assert.deepEqual(st.archive, [{ month: "2026-11", grown: 2, withered: 0, minutes: 50 }]);
  assert.deepEqual(st.streak, { current: 0, longest: 4, lastDay: null });
  assert.deepEqual(st.totals, { trees: 9, withered: 0, minutes: 2 });
});

test("normalizeState keeps known species and falls back to oak for settings, active and history", () => {
  assert.equal(defaultState().settings.species, "oak");
  assert.equal(normalizeState({ settings: { species: "dream" } }).settings.species, "dream");
  for (const bad of ["nope", 7, null, undefined]) {
    assert.equal(normalizeState({ settings: { species: bad } }).settings.species, "oak");
  }
  const now = at(2026, 12, 17, 12);
  const focus = (extra = {}) => ({
    kind: "focus",
    id: "s1",
    startedAt: now,
    endsAt: now + 60000,
    plannedMinutes: 25,
    ...extra,
  });
  assert.equal(normalizeState({ active: focus({ species: "almanac" }) }, now).active.species, "almanac");
  assert.equal(normalizeState({ active: focus({ species: "nope" }) }, now).active.species, "oak");
  assert.equal(normalizeState({ active: focus() }, now).active.species, "oak");
  const hist = normalizeState(
    {
      sessions: [
        { kind: "focus", date: "2026-12-17", result: "grown", plannedMinutes: 25, species: "papercut" },
        { kind: "focus", date: "2026-12-16", result: "grown", plannedMinutes: 25, species: "nope" },
        { kind: "focus", date: "2026-12-15", result: "grown", plannedMinutes: 25 },
      ],
    },
    now,
  );
  assert.deepEqual(hist.sessions.map((s) => s.species), ["papercut", "oak", "oak"]);
});

test("normalizeState clamps the sync period setting to supported hours", () => {
  assert.equal(defaultState().settings.syncPeriodHours, 24);
  assert.equal(normalizeState({ settings: {} }).settings.syncPeriodHours, 24);
  assert.equal(normalizeState({ settings: { syncPeriodHours: 0 } }).settings.syncPeriodHours, 1);
  assert.equal(normalizeState({ settings: { syncPeriodHours: 999 } }).settings.syncPeriodHours, 168);
  assert.equal(normalizeState({ settings: { syncPeriodHours: "x" } }).settings.syncPeriodHours, 24);
  assert.equal(normalizeState({ settings: { syncPeriodHours: 12.6 } }).settings.syncPeriodHours, 13);
});

test("a running timer with impossible numbers is dropped and damaged sessions are repaired", () => {
  const now = at(2026, 12, 17, 12);
  const st = normalizeState(
    {
      active: { kind: "focus", startedAt: "x", endsAt: 5, plannedMinutes: 999, todoText: "  a  b ", lastSeenAt: null },
      sessions: [
        { kind: "focus", date: "2026-12-17", result: "grown", plannedMinutes: 40, minutes: "x", tier: "nope", todoText: 5 },
        { kind: "focus", date: "2026-12-16", result: "weird", plannedMinutes: 10, minutes: 99 },
        { kind: "focus", date: "yesterday", result: "grown" },
      ],
    },
    now,
  );
  assert.equal(st.active, null);
  assert.equal(st.sessions.length, 2);
  assert.equal(st.sessions[0].minutes, 40, "a grown session without usable minutes falls back to its plan");
  assert.equal(st.sessions[0].tier, "big");
  assert.equal(st.sessions[0].todoText, null);
  assert.equal(st.sessions[1].result, "withered");
  assert.equal(st.sessions[1].minutes, 0);

  const running = normalizeState(
    {
      active: { kind: "focus", id: "s1", startedAt: now, endsAt: now + 60000, plannedMinutes: 65, todoId: "t1", todoText: " 写  周报 ", lastSeenAt: now - 5 },
    },
    now,
  );
  assert.equal(running.active.plannedMinutes, 65);
  assert.equal(running.active.tier, "ancient");
  assert.equal(running.active.todoText, "写 周报");
  assert.equal(running.active.lastSeenAt, now - 5);
  const resting = normalizeState({ active: { kind: "break", startedAt: now, endsAt: now + 1000 } }, now);
  assert.equal(resting.active.minutes, 5);
  assert.equal(normalizeState({ active: { kind: "focus", startedAt: now, endsAt: now } }, now).active, null);
});

test("pruneSessions folds detail older than the window into monthly totals", () => {
  const st = defaultState();
  st.sessions = [
    { kind: "focus", date: "2026-08-31", result: "grown", minutes: 25 },
    { kind: "focus", date: "2026-09-01", result: "grown", minutes: 50 },
    { kind: "focus", date: "2026-09-17", result: "withered", minutes: 0 },
    { kind: "focus", date: "2026-09-18", result: "grown", minutes: 25 },
    { kind: "focus", date: "2026-12-17", result: "grown", minutes: 25 },
  ];
  st.archive = [{ month: "2026-08", grown: 1, withered: 0, minutes: 25 }];
  pruneSessions(st, "2026-12-17");
  assert.deepEqual(st.sessions.map((s) => s.date), ["2026-09-18", "2026-12-17"]);
  assert.deepEqual(st.archive, [
    { month: "2026-08", grown: 2, withered: 0, minutes: 50 },
    { month: "2026-09", grown: 1, withered: 1, minutes: 50 },
  ]);
  const before = JSON.stringify(st);
  pruneSessions(st, "2026-12-17");
  assert.equal(JSON.stringify(st), before, "nothing older: the state is left alone");
  assert.equal(SESSION_DETAIL_DAYS, 90);
  // Loading old data prunes it too.
  const loaded = normalizeState({ sessions: st.sessions.concat([{ kind: "focus", date: "2020-01-01", result: "grown", minutes: 10 }]) }, at(2026, 12, 17));
  assert.equal(loaded.sessions.some((s) => s.date === "2020-01-01"), false);
  assert.equal(loaded.archive.find((a) => a.month === "2020-01").minutes, 10);
});

test("createStore round-trips state through state.json", async () => {
  const home = await tempHome("tf-store-");
  resetMock(home);
  const file = statePath();
  const a = createStore();
  await a.load();
  assert.equal(a.notice, null);
  a.state.todos.push(todo("milk"));
  a.state.settings.lang = "en";
  a.state.settings.hideNotDue = true;
  await a.save();
  assert.equal(a.lastError, null);
  assert.equal((await read(file)).settings.lang, "en");

  const b = createStore();
  await b.load();
  assert.equal(b.state.todos[0].text, "milk");
  assert.equal(b.state.settings.hideNotDue, true);
  const before = await fs.stat(file);
  await b.save();
  assert.equal((await fs.stat(file)).mtimeMs, before.mtimeMs, "unchanged state is not rewritten");
  await fs.rm(home, { recursive: true, force: true });
});

test("rapid saves collapse into one write of the newest state", async () => {
  const home = await tempHome("tf-store-coalesce-");
  const g = resetMock(home);
  const a = createStore();
  await a.load();
  a.state.todos.push(todo("one"));
  const first = a.save();
  a.state.todos.push(todo("two"));
  const second = a.save();
  a.state.todos.push(todo("three"));
  const third = a.save();
  await Promise.all([first, second, third]);
  assert.deepEqual(
    (await read(statePath())).todos.map((t) => t.text),
    ["one", "two", "three"],
  );
  assert.equal(g.writes, 1, "only the newest snapshot reached the disk");
  assert.equal(a.lastError, null);
  await fs.rm(home, { recursive: true, force: true });
});

test("a file changed by someone else is kept under backups before the latest state wins", async () => {
  const home = await tempHome("tf-store-conflict-");
  resetMock(home);
  const a = createStore();
  await a.load();
  a.state.todos.push(todo("first"));
  await a.save();
  await fs.writeFile(statePath(), JSON.stringify({ todos: [{ id: "t9", text: "theirs" }] }), "utf8");
  a.state.todos.push(todo("mine"));
  await a.save();
  assert.equal(a.lastError, null);
  assert.deepEqual((await read(statePath())).todos.map((t) => t.text), ["first", "mine"]);
  const conflicts = await namesIn(backupDir(), "conflict-");
  assert.equal(conflicts.length, 1);
  assert.deepEqual((await read(backupDir() + "/" + conflicts[0])).todos.map((t) => t.text), ["theirs"]);
  await fs.rm(home, { recursive: true, force: true });
});

test("a failed write is reported and retried on the next save", async () => {
  const home = await tempHome("tf-store-fail-");
  const g = resetMock(home);
  const a = createStore();
  await a.load();
  a.state.todos.push(todo("milk"));
  g.failWrites = 2;
  await a.save();
  assert.ok(a.lastError, "the failure is kept for the panel to show");
  assert.equal(await fs.readFile(statePath(), "utf8").catch(() => null), null);
  g.failWrites = 0;
  await a.save();
  assert.equal(a.lastError, null);
  assert.deepEqual((await read(statePath())).todos.map((t) => t.text), ["milk"]);
  await fs.rm(home, { recursive: true, force: true });
});

test("unreadable JSON is backed up and the mod starts from defaults", async () => {
  const home = await tempHome("tf-store-corrupt-");
  resetMock(home);
  await fs.mkdir(path.dirname(statePath()), { recursive: true });
  await fs.writeFile(statePath(), "{ not json", "utf8");
  const a = createStore();
  await a.load();
  assert.equal(a.notice, "corrupt");
  assert.deepEqual(a.state, defaultState());
  const copies = await namesIn(backupDir(), "corrupt-");
  assert.equal(copies.length, 1);
  assert.equal(await fs.readFile(backupDir() + "/" + copies[0], "utf8"), "{ not json");
  await fs.rm(home, { recursive: true, force: true });
});

test("manual backups are kept to the newest few and the latest can be restored", async () => {
  const home = await tempHome("tf-store-backup-");
  resetMock(home);
  const a = createStore();
  await a.load();
  assert.deepEqual(await a.listBackups(), []);
  assert.equal(await a.restoreLatest(), null);
  a.state.todos.push(todo("keep"), todo("later"));
  const first = await a.backup();
  await fs.writeFile(first, JSON.stringify({ version: STATE_VERSION, todos: [todo("keep")] }), "utf8");
  const restored = await a.restoreLatest();
  assert.deepEqual(restored.todos.map((t) => t.text), ["keep"]);
  await a.save();
  assert.deepEqual((await read(statePath())).todos.map((t) => t.text), ["keep"]);

  for (let i = 0; i < BACKUP_KEEP + 3; i++) {
    await fs.writeFile(backupDir() + "/state-2020010" + i + "-000000.json", "{}", "utf8");
  }
  await a.backup();
  const kept = await a.listBackups();
  assert.equal(kept.length, BACKUP_KEEP);
  assert.ok(kept.every((n) => !/^state-2020010[0-2]-/.test(n)), "the oldest copies are gone");
  // A damaged newest backup is skipped and the previous one is restored.
  await fs.writeFile(
    backupDir() + "/" + kept[kept.length - 2],
    JSON.stringify({ version: STATE_VERSION, todos: [todo("fallback")] }),
    "utf8",
  );
  await fs.writeFile(backupDir() + "/" + kept[kept.length - 1], "{oops", "utf8");
  const fallback = await a.restoreLatest();
  assert.deepEqual(fallback.todos.map((t) => t.text), ["fallback"]);
  assert.deepEqual(a.lastRestoreInfo, {
    skipped: 1,
    skippedUnreadable: 1,
    skippedFuture: 0,
    backup: kept[kept.length - 2],
  });
  // When every copy is unreadable nothing is restored, and the skip count says why.
  for (const n of kept) await fs.writeFile(backupDir() + "/" + n, "{oops", "utf8");
  assert.equal(await a.restoreLatest(), null);
  assert.deepEqual(a.lastRestoreInfo, {
    skipped: kept.length,
    skippedUnreadable: kept.length,
    skippedFuture: 0,
    backup: null,
  });
  await fs.rm(home, { recursive: true, force: true });
});

test("a newer-version backup is skipped, not imported as v2", async () => {
  const home = await tempHome("tf-store-restore-future-");
  resetMock(home);
  await fs.mkdir(backupDir(), { recursive: true });
  await fs.writeFile(
    backupDir() + "/state-20260101-000000.json",
    JSON.stringify({ version: STATE_VERSION, todos: [todo("older")] }),
    "utf8",
  );
  await fs.writeFile(
    backupDir() + "/state-20260201-000000.json",
    JSON.stringify({ version: STATE_VERSION + 1, todos: [todo("future")] }),
    "utf8",
  );
  const a = createStore();
  const restored = await a.restoreLatest();
  assert.deepEqual(restored.todos.map((t) => t.text), ["older"]);
  assert.deepEqual(a.lastRestoreInfo, {
    skipped: 1,
    skippedUnreadable: 0,
    skippedFuture: 1,
    backup: "state-20260101-000000.json",
  });
  await fs.rm(home, { recursive: true, force: true });
});

test("a backup that is not a recognizable state is skipped instead of restoring defaults", async () => {
  const home = await tempHome("tf-store-restore-empty-");
  resetMock(home);
  await fs.mkdir(backupDir(), { recursive: true });
  await fs.writeFile(backupDir() + "/state-20260101-000000.json", "{}", "utf8");
  await fs.writeFile(backupDir() + "/state-20260102-000000.json", "[]", "utf8");
  await fs.writeFile(backupDir() + "/state-20260103-000000.json", JSON.stringify({ version: 999, todos: [] }), "utf8");
  await fs.writeFile(backupDir() + "/state-20260104-000000.json", JSON.stringify({ version: null, todos: [] }), "utf8");
  await fs.writeFile(backupDir() + "/state-20260105-000000.json", JSON.stringify({ version: 2 }), "utf8");
  await fs.writeFile(backupDir() + "/state-20260106-000000.json", JSON.stringify({ version: "2", todos: [] }), "utf8");
  const a = createStore();
  assert.equal(await a.restoreLatest(), null);
  assert.deepEqual(a.lastRestoreInfo, { skipped: 6, skippedUnreadable: 5, skippedFuture: 1, backup: null });
  await fs.rm(home, { recursive: true, force: true });
});

test("a state file from a newer version is backed up and never silently rewritten", async () => {
  const home = await tempHome("tf-store-future-");
  resetMock(home);
  await fs.mkdir(path.dirname(statePath()), { recursive: true });
  const text = JSON.stringify({ version: STATE_VERSION + 1, todos: [{ text: "future-only" }], unknownField: { x: 1 } });
  await fs.writeFile(statePath(), text, "utf8");
  const a = createStore();
  await a.load();
  assert.equal(a.notice, "future");
  assert.deepEqual(a.state, defaultState());
  const copies = await namesIn(backupDir(), "future-");
  assert.equal(copies.length, 1);
  assert.equal(await fs.readFile(backupDir() + "/" + copies[0], "utf8"), text, "the original text is preserved verbatim");
  await fs.rm(home, { recursive: true, force: true });
});
