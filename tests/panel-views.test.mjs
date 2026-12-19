// What the panel looks like as a tree: the ids every test and every person
// relies on, that every colour comes from theme() tokens, and that switching
// language or appearance changes the words and the colours and nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { allStrings, bootPanel, click, callVal, dayKey, findById, snapshotTree, textOf, walk } from "./helpers.mjs";

const LIGHT = {
  background: "#ffffff", canvas: "#fafaf9", surface: "#ffffff", raised: "#f6f6f6",
  border: "#00000017", input: "#00000026", foreground: "#1b1b1e", muted: "#69696b",
  dim: "#7f7f81", hover: "#0000000c", selected: "#00000012",
  accent: "#1f62d0", accent_foreground: "#ffffff", solid: "#1b1b1e", solid_foreground: "#ffffff",
  idle: "#a8a8aa", blocked: "#d1242f", chrome: "#f0f0f0",
};
const DARK = {
  background: "#121214", canvas: "#17171a", surface: "#1b1b1f", raised: "#242429",
  border: "#ffffff1f", input: "#ffffff29", foreground: "#ececee", muted: "#a0a0a6",
  dim: "#77777d", hover: "#ffffff12", selected: "#ffffff1a",
  accent: "#6ea8ff", accent_foreground: "#0a1020", solid: "#ececee", solid_foreground: "#1b1b1e",
  idle: "#5c5c63", blocked: "#f85149", chrome: "#18181b",
};

// The items' own words follow the language too, so an English panel holds no
// Chinese at all beyond the name of the language.
const WORDS = {
  zh: { open: "写周报", note: "周五前", sub: "列提纲", done: "读书", daily: "健身", dailySub: "热身" },
  en: { open: "Weekly report", note: "Before Friday", sub: "Outline", done: "Reading", daily: "Workout", dailySub: "Warm up" },
};

const fullState = (lang) => {
  const w = WORDS[lang] ?? WORDS.zh;
  return {
    settings: { mode: "manual", sound: true, lastMinutes: 25, lang, hideNotDue: false },
    todos: [
      { id: "t1", text: w.open, note: w.note, sub: [{ id: "s1", text: w.sub, done: false }], done: false, createdAt: 1, doneAt: null },
      { id: "t2", text: w.done, note: "", sub: [], done: true, createdAt: 2, doneAt: 3 },
    ],
    dailies: [
      {
        id: "d1", text: w.daily, note: "", createdAt: 1, startDate: "2026-12-14", paused: false,
        repeat: { freq: "weekly", every: 1, days: [true, true, true, true, true, true, true], monthDay: 14 },
        doneDays: [dayKey(-1)], sub: [{ id: "u1", text: w.dailySub, done: false }], subDoneDay: null, subDoneIds: [],
      },
    ],
    sessions: [
      { id: "f1", kind: "focus", date: dayKey(), startedAt: 1, endedAt: 2, plannedMinutes: 25, minutes: 25, result: "grown", cause: null, todoId: "t1", todoText: w.open, species: "oak", tier: "sapling" },
      { id: "f2", kind: "focus", date: dayKey(), startedAt: 3, endedAt: 4, plannedMinutes: 10, minutes: 0, result: "withered", cause: "gave-up", todoId: null, todoText: null, species: "oak", tier: "seedling" },
    ],
    archive: [{ month: "2026-11", grown: 12, withered: 1, minutes: 300 }],
    streak: { current: 3, longest: 5, lastDay: dayKey() },
    totals: { trees: 40, withered: 2, minutes: 1000 },
  };
};

// Every panel open at once: settings, the schedule editor, both details
// panels, the done list and today's detail.
function openEverything(panel, cx) {
  click(panel.render(cx), "tf-settings", cx);
  click(panel.render(cx), "tf-expand-t1", cx);
  click(panel.render(cx), "tf-done-toggle", cx);
  click(panel.render(cx), "tf-dexpand-d1", cx);
  click(panel.render(cx), "tf-dedit-d1", cx);
  click(panel.render(cx), "tf-day-" + dayKey(), cx);
}

const expectedIds = () => [
  "tf-root", "tf-settings", "tf-scroll",
  "tf-mode-leave", "tf-mode-manual", "tf-mode-none", "tf-sound", "tf-hidenotdue", "tf-lang-zh", "tf-lang-en",
  "tf-habitica", "tf-habitica-user", "tf-habitica-token", "tf-habitica-connect", "tf-habitica-web",
  "tf-backup", "tf-restore-ask", "tf-clear-ask",
  "tf-dial", "tf-species-trigger", "tf-start",
  "tf-todo-input",
  "tf-todo-t1", "tf-check-t1", "tf-text-t1", "tf-play-t1", "tf-expand-t1", "tf-del-t1",
  "tf-details-t1", "tf-note-t1", "tf-subcheck-t1-s1", "tf-subdel-t1-s1", "tf-sub-t1",
  "tf-done-toggle", "tf-clear-done",
  "tf-todo-t2", "tf-check-t2", "tf-text-t2", "tf-expand-t2", "tf-del-t2",
  "tf-daily-input",
  "tf-daily-d1", "tf-dcheck-d1", "tf-dtext-d1", "tf-dedit-d1", "tf-dexpand-d1", "tf-ddel-d1",
  "tf-ddetails-d1", "tf-dnote-d1", "tf-dsubcheck-d1-u1", "tf-dsubdel-d1-u1", "tf-dsub-d1",
  "tf-deditor-d1", "tf-dfreq-d1-daily", "tf-dfreq-d1-weekly", "tf-dfreq-d1-monthly", "tf-dfreq-d1-yearly",
  "tf-devery-dec-d1", "tf-devery-inc-d1",
  "tf-dday-d1-0", "tf-dday-d1-1", "tf-dday-d1-2", "tf-dday-d1-3", "tf-dday-d1-4", "tf-dday-d1-5", "tf-dday-d1-6",
  "tf-dstart-dec-d1", "tf-dstart-inc-d1", "tf-dstart-today-d1",
  "tf-dup-d1", "tf-ddown-d1", "tf-dpause-d1", "tf-dedit-close-d1",
  "tf-day-" + dayKey(-6), "tf-day-" + dayKey(-5), "tf-day-" + dayKey(-4), "tf-day-" + dayKey(-3),
  "tf-day-" + dayKey(-2), "tf-day-" + dayKey(-1), "tf-day-" + dayKey(),
];

test("structure: a full panel has the same ids in the same order in both languages", async () => {
  const zh = await bootPanel("view-zh", { state: fullState("zh") });
  openEverything(zh.panel, zh.cx);
  const zhTree = snapshotTree(zh.panel.render(zh.cx));
  assert.deepEqual(zhTree.map((r) => r.id), expectedIds());
  const zhText = textOf(zh.panel.render(zh.cx));
  assert.match(zhText, /专注花园/);
  assert.match(zhText, /更早记录/);
  assert.match(zhText, /连续 3 天/);
  assert.match(zhText, /累计 40 棵/);
  assert.match(zhText, /1 棵 · 25 分钟/);
  assert.match(zhText, /0\/1/);
  // Tooltips are words too.
  assert.equal(zhTree.find((r) => r.id === "tf-play-t1").tooltip, "开始专注并绑定这条待办");
  assert.equal(zhTree.find((r) => r.id === "tf-dedit-d1").tooltip, "重复周期");
  assert.equal(zhTree.find((r) => r.id === "tf-del-t1").tooltip, "删除");
  await zh.cleanup();

  const en = await bootPanel("view-en", { state: fullState("en") });
  openEverything(en.panel, en.cx);
  const enTree = snapshotTree(en.panel.render(en.cx));
  assert.deepEqual(enTree.map((r) => r.id), expectedIds());
  assert.equal(enTree.find((r) => r.id === "tf-play-t1").tooltip, "Start focus bound to this todo");
  assert.equal(enTree.find((r) => r.id === "tf-dedit-d1").tooltip, "Repeat");
  const enText = textOf(en.panel.render(en.cx));
  assert.match(enText, /1 tree · 25 min/);
  assert.match(enText, /12 trees · 5 h/);
  assert.match(enText, /40 trees total/);
  assert.doesNotMatch(enText, /1 trees/);
  const english = allStrings(en.panel.render(en.cx));
  const chinese = english.filter((s) => /[\u4e00-\u9fff]/.test(s));
  assert.deepEqual([...new Set(chinese)], ["中文"], "the only Chinese left is the name of the language");
  await en.cleanup();
});

test("theme: colours follow theme() tokens for light and dark appearances", async () => {
  const { panel, cx, g, cleanup } = await bootPanel("view-theme", { state: fullState("zh") });
  openEverything(panel, cx);
  const plantOf = (root) => {
    let hit = null;
    walk(root, (n) => {
      if (!hit && n.tag === "svg" && String(n.path || "").includes("/plant-")) hit = n;
    });
    return hit;
  };
  // The ink of a control sits on its children, so read the whole subtree.
  const inksUnder = (node) => {
    const out = new Set();
    walk(node, (n) => {
      const c = callVal(n, "text_color");
      if (c) out.add(c);
    });
    return [...out];
  };
  const palette = new Set(Object.values(LIGHT).concat(Object.values(DARK)));

  for (const colors of [LIGHT, DARK]) {
    g.colors = colors;
    const root = panel.render(cx);
    assert.equal(callVal(findById(root, "tf-root"), "bg"), colors.background);
    const start = findById(root, "tf-start");
    assert.equal(callVal(start, "bg"), colors.solid);
    assert.deepEqual(inksUnder(start), [colors.solid_foreground], "the start button's ink is the solid foreground");
    assert.equal(callVal(findById(root, "tf-dial"), "bg"), colors.raised);
    const plant = plantOf(root);
    assert.ok(plant && plant.path.endsWith("plant-sapling.svg"));
    assert.equal(callVal(plant, "text_color"), colors.muted);
    assert.equal(callVal(findById(root, "tf-mode-manual"), "bg"), colors.selected);
    assert.equal(callVal(findById(root, "tf-check-t2"), "bg"), colors.accent, "a done todo's box is the accent");
    assert.equal(callVal(findById(root, "tf-dfreq-d1-weekly"), "bg"), colors.accent, "the active choice is the accent");

    // No colour in the tree is one the theme did not provide.
    for (const s of allStrings(root)) {
      if (s.startsWith("#")) assert.ok(palette.has(s), "a colour outside the theme: " + s);
      assert.ok(!/^(rgb|hsl)a?\(/.test(s), "a colour outside the theme: " + s);
    }
  }
  await cleanup();
});

test("structure: the scroll area holds the cards in order and nothing is dropped", async () => {
  const { panel, cx, cleanup } = await bootPanel("view-order", { state: fullState("zh") });
  const root = panel.render(cx);
  const scroll = findById(root, "tf-scroll");
  const kids = scroll._children.filter((c) => c && typeof c === "object");
  assert.equal(kids.length, 7, "dial, todos, dailies, today's forest, the week, the archive, and the stats line");
  const cards = kids.slice(0, -1);
  assert.ok(cards.every((c) => callVal(c, "rounded") === 14), "every card is rounded 14");
  assert.ok(findById(cards[0], "tf-dial"), "the first card is the dial");
  const dialRow = cards[0]._children[0];
  const dialRowMethods = new Set((dialRow.calls || []).map(([name]) => name));
  assert.ok(
    dialRowMethods.has("w_full") && dialRowMethods.has("justify_center"),
    "the dial sits in a full-width row centered horizontally",
  );
  const titles = ["25:00", "待办", "每日任务", "今日森林", "最近 7 天", "更早记录"];
  titles.forEach((title, i) => assert.match(textOf(cards[i]), new RegExp(title), "card " + i + " is " + title));
  // The stats line is the last thing in the scroll area.
  assert.equal(kids.at(-1).tag, "h_flex");
  assert.match(textOf(kids.at(-1)), /累计 40 棵/);
  await cleanup();
});

test("forest: the archive shows six months and expands to every recorded month", async () => {
  const archive = Array.from({ length: 9 }, (_, i) => ({
    month: "2026-0" + (i + 1),
    grown: 2,
    withered: 0,
    minutes: 100,
  }));
  const { panel, cx, cleanup } = await bootPanel("view-archive", { state: { archive } });
  let root = panel.render(cx);
  let text = textOf(root);
  assert.match(text, /更早记录/);
  assert.match(text, /2026-09/);
  assert.match(text, /2026-04/);
  assert.doesNotMatch(text, /2026-03/);
  assert.ok(findById(root, "tf-archive-toggle"));
  assert.match(text, /展开全部（9 个月）/);
  click(root, "tf-archive-toggle", cx);
  root = panel.render(cx);
  text = textOf(root);
  assert.match(text, /2026-01/);
  assert.match(text, /2026-09/);
  assert.match(text, /收起更早记录/);
  click(root, "tf-archive-toggle", cx);
  text = textOf(panel.render(cx));
  assert.doesNotMatch(text, /2026-03/);
  assert.match(text, /2026-04/);
  await cleanup();
});
