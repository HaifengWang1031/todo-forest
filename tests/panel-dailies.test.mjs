// Daily tasks end to end: adding, checking off for today, the reset on a new
// day, reordering, pausing, hiding what is not due, deleting, and the inline
// schedule editor.
import test from "node:test";
import assert from "node:assert/strict";
import { dayOf } from "../src/focus/text.js";
import { shiftDay } from "../src/focus/stats.js";
import { bootPanel, click, findById, runAfterTimers, textOf } from "./helpers.mjs";

const add = (panel, cx, text) => {
  panel.dailyInput.set_value(text);
  panel.dailyInput.handlers.submit[0]({}, cx);
};
const today = () => dayOf(Date.now());
const escape = (panel, cx) => findById(panel.render(cx), "tf-root").handlers.keyDown[0]({ keystroke: "escape" }, cx);

test("dailies: add, check off today, reset on the next day, delete and undo", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("daily");
  let root = panel.render(cx);
  assert.match(textOf(root), /还没有每日任务，添加一条吧/);

  add(panel, cx, "每日读书 20 分钟");
  const daily = panel.state.dailies[0];
  assert.equal(daily.text, "每日读书 20 分钟");
  assert.equal(daily.startDate, today());
  assert.deepEqual(daily.doneDays, []);
  assert.equal(daily.repeat.freq, "daily");
  assert.equal(daily.repeat.every, 1);
  assert.equal(daily.paused, false);
  assert.deepEqual(daily.sub, []);
  assert.equal(panel.dailyInput.value(), "");

  root = panel.render(cx);
  assert.match(textOf(root), /每日任务/);
  assert.match(textOf(root), /今日 0\/1/);
  assert.match(textOf(root), /每天/);
  assert.ok(findById(root, "tf-dcheck-" + daily.id));

  // Checking records today and starts a one-day streak.
  click(root, "tf-dcheck-" + daily.id, cx);
  assert.deepEqual(daily.doneDays, [today()]);
  root = panel.render(cx);
  assert.match(textOf(root), /今日 1\/1/);
  assert.match(textOf(root), /连续 1 天/);
  await panel.store.whenSaved();
  assert.deepEqual((await saved()).dailies[0].doneDays, [today()]);

  // Unchecking takes today off again.
  click(root, "tf-dcheck-" + daily.id, cx);
  assert.deepEqual(daily.doneDays, []);
  assert.match(textOf(panel.render(cx)), /今日 0\/1/);
  click(panel.render(cx), "tf-dcheck-" + daily.id, cx);

  // A tick from another day does not count as done today, and is kept.
  const twoDaysAgo = shiftDay(today(), -2);
  daily.doneDays = [twoDaysAgo];
  root = panel.render(cx);
  assert.match(textOf(root), /今日 0\/1/);
  click(root, "tf-dcheck-" + daily.id, cx);
  assert.deepEqual(daily.doneDays, [twoDaysAgo, today()]);
  assert.match(textOf(panel.render(cx)), /今日 1\/1/);

  // Ticks older than the history window are dropped.
  daily.doneDays = ["2000-01-03"];
  click(panel.render(cx), "tf-dcheck-" + daily.id, cx);
  assert.deepEqual(daily.doneDays, [today()]);

  // Delete, then take it back.
  click(panel.render(cx), "tf-ddel-" + daily.id, cx);
  assert.equal(panel.state.dailies.length, 0);
  root = panel.render(cx);
  assert.match(textOf(root), /已删除每日任务「每日读书 20 分钟」/);
  assert.match(textOf(root), /还没有每日任务，添加一条吧/);
  click(root, "tf-undo", cx);
  assert.equal(panel.state.dailies.length, 1);
  assert.equal(panel.state.dailies[0].text, "每日读书 20 分钟");
  assert.match(textOf(panel.render(cx)), /今日 1\/1/, "the restored daily keeps its tick");
  await cleanup();
});

test("dailies: a new calendar day clears the ticks without any background job", async () => {
  const { panel, cx, cleanup } = await bootPanel("daily-reset");
  add(panel, cx, "读书");
  const daily = panel.state.dailies[0];
  const yesterday = shiftDay(today(), -1);
  // It was ticked yesterday, and the panel has been open ever since.
  daily.startDate = shiftDay(today(), -3);
  daily.doneDays = [yesterday];
  panel.renderDay = yesterday;
  const before = cx.notifies;
  panel.tick(cx);
  assert.equal(cx.notifies, before + 1, "a new day repaints even with no timer running");
  assert.equal(panel.renderDay, today());
  let root = panel.render(cx);
  assert.match(textOf(root), /今日 0\/1/);
  assert.match(textOf(root), /连续 1 天/, "yesterday's tick still counts");
  assert.deepEqual(daily.doneDays, [yesterday], "the record of yesterday stays in history");

  // Ticking today makes it two days in a row.
  click(root, "tf-dcheck-" + daily.id, cx);
  assert.deepEqual(daily.doneDays, [yesterday, today()]);
  assert.match(textOf(panel.render(cx)), /连续 2 天/);
  await cleanup();
});

test("dailies: reorder, pause, rename, and hide what is not due", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("daily-more");
  add(panel, cx, "读书");
  add(panel, cx, "健身");
  add(panel, cx, "写日记");
  const [diary, gym, read] = panel.state.dailies.map((d) => d.id);

  // Reorder from the schedule editor.
  click(panel.render(cx), "tf-dedit-" + gym, cx);
  click(panel.render(cx), "tf-dup-" + gym, cx);
  assert.deepEqual(panel.state.dailies.map((d) => d.id), [gym, diary, read]);
  click(panel.render(cx), "tf-ddown-" + gym, cx);
  assert.deepEqual(panel.state.dailies.map((d) => d.id), [diary, gym, read]);
  escape(panel, cx);
  assert.equal(panel.ui.editor, null);

  // Pause from the editor: not due, no tick box, no streak.
  click(panel.render(cx), "tf-dedit-" + read, cx);
  click(panel.render(cx), "tf-dpause-" + read, cx);
  assert.equal(panel.state.dailies.find((d) => d.id === read).paused, true);
  let root = panel.render(cx);
  assert.match(textOf(root), /已暂停/);
  assert.match(textOf(root), /今日 0\/2/);
  assert.ok(!findById(root, "tf-dcheck-" + read));
  assert.match(textOf(root), /已暂停，不会到期/);
  click(root, "tf-dpause-" + read, cx);
  assert.equal(panel.state.dailies.find((d) => d.id === read).paused, false);
  assert.ok(findById(panel.render(cx), "tf-dcheck-" + read));
  escape(panel, cx);

  // Rename by clicking the title.
  click(panel.render(cx), "tf-dtext-" + diary, cx);
  const field = panel.inputs.get("rename:daily:" + diary);
  assert.equal(field.value(), "写日记");
  field.set_value("睡前日记");
  field.handlers.submit[0]({}, cx);
  assert.equal(panel.state.dailies.find((d) => d.id === diary).text, "睡前日记");
  assert.match(textOf(panel.render(cx)), /已改名为「睡前日记」/);

  // Hide what is not due: a weekly daily with no active days disappears,
  // while a paused one stays so it can be resumed.
  const noDays = panel.state.dailies.find((x) => x.id === read);
  noDays.repeat = { freq: "weekly", every: 1, days: [false, false, false, false, false, false, false], monthDay: 1 };
  panel.state.dailies.find((x) => x.id === gym).paused = true;
  root = panel.render(cx);
  assert.match(textOf(root), /今日无需/);
  assert.match(textOf(root), /未排期/);
  assert.match(textOf(root), /已暂停/);
  click(root, "tf-settings", cx);
  click(panel.render(cx), "tf-hidenotdue", cx);
  assert.equal(panel.state.settings.hideNotDue, true);
  root = panel.render(cx);
  assert.ok(!findById(root, "tf-daily-" + read), "a daily that is not due is hidden");
  assert.ok(findById(root, "tf-daily-" + gym), "a paused daily stays visible");
  assert.ok(findById(root, "tf-daily-" + diary));
  click(root, "tf-hidenotdue", cx);
  assert.ok(findById(panel.render(cx), "tf-daily-" + read));

  await panel.store.whenSaved();
  const st = await saved();
  assert.deepEqual(st.dailies.map((x) => x.id), [diary, gym, read]);
  assert.equal(st.dailies[0].text, "睡前日记");
  assert.equal(st.settings.hideNotDue, false);
  await cleanup();
});

test("dailies: a daily that is not due today cannot be checked off", async () => {
  const { panel, cx, cleanup } = await bootPanel("daily-notdue");
  add(panel, cx, "每周健身");
  const d = panel.state.dailies[0];
  d.repeat = { freq: "weekly", every: 1, days: [false, false, false, false, false, false, false], monthDay: 1 };
  let root = panel.render(cx);
  assert.match(textOf(root), /今日无需/);
  assert.match(textOf(root), /今日 0\/0/);
  assert.ok(!findById(root, "tf-dcheck-" + d.id), "no tick box for a daily that is not due");
  assert.equal(findById(root, "tf-dtext-" + d.id).tooltipText, "点击改名 · 回车保存 · Esc 取消");
  // The action itself refuses too.
  const before = JSON.stringify(panel.state.dailies);
  click(root, "tf-dedit-" + d.id, cx);
  assert.ok(findById(panel.render(cx), "tf-deditor-" + d.id));
  assert.equal(JSON.stringify(panel.state.dailies), before);
  await cleanup();
});

test("schedule editor: frequency, interval, weekdays, day of month, year, start date", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("daily-repeat");
  add(panel, cx, "每周健身");
  const d = panel.state.dailies[0];
  assert.equal(d.repeat.freq, "daily");
  assert.match(textOf(panel.render(cx)), /每天/);

  // The schedule chip opens the inline editor.
  let root = panel.render(cx);
  assert.equal(findById(root, "tf-dedit-" + d.id).tooltipText, "重复周期");
  click(root, "tf-dedit-" + d.id, cx);
  root = panel.render(cx);
  assert.match(textOf(root), /重复周期/);
  assert.match(textOf(root), /重复间隔/);
  assert.match(textOf(root), /开始日期/);
  assert.match(textOf(root), /每天重复；从 \d{4}-\d{2}-\d{2} 起/);

  // Weekly with Monday, Wednesday and Friday, every two weeks.
  click(root, "tf-dfreq-" + d.id + "-weekly", cx);
  assert.equal(d.repeat.freq, "weekly");
  for (const i of [1, 3, 5, 6]) click(panel.render(cx), "tf-dday-" + d.id + "-" + i, cx);
  assert.deepEqual(d.repeat.days, [true, false, true, false, true, false, false]);
  click(panel.render(cx), "tf-devery-inc-" + d.id, cx);
  assert.equal(d.repeat.every, 2);
  await panel.store.whenSaved();
  let st = await saved();
  assert.equal(st.dailies[0].repeat.freq, "weekly");
  assert.equal(st.dailies[0].repeat.every, 2);
  assert.deepEqual(st.dailies[0].repeat.days, [true, false, true, false, true, false, false]);
  root = panel.render(cx);
  assert.match(textOf(root), /每 2 周 · 一、三、五/);
  assert.match(textOf(root), /每 2 周的一、三、五重复/);
  // The interval is clamped at both ends.
  for (let i = 0; i < 5; i++) click(panel.render(cx), "tf-devery-dec-" + d.id, cx);
  assert.equal(d.repeat.every, 1);
  assert.match(textOf(panel.render(cx)), /每周一、三、五/);
  for (let i = 0; i < 120; i++) click(panel.render(cx), "tf-devery-inc-" + d.id, cx);
  assert.equal(d.repeat.every, 99);

  // Monthly: the day of the month, clamped to 1..31, with the month-end note.
  click(panel.render(cx), "tf-dfreq-" + d.id + "-monthly", cx);
  assert.equal(d.repeat.freq, "monthly");
  assert.ok(findById(panel.render(cx), "tf-dmday-inc-" + d.id));
  assert.ok(!findById(panel.render(cx), "tf-dday-" + d.id + "-0"));
  d.repeat = { ...d.repeat, every: 1, monthDay: 30 };
  click(panel.render(cx), "tf-dmday-inc-" + d.id, cx);
  assert.equal(d.repeat.monthDay, 31);
  click(panel.render(cx), "tf-dmday-inc-" + d.id, cx);
  assert.equal(d.repeat.monthDay, 31, "31 is the last day there is");
  assert.match(textOf(panel.render(cx)), /每月 31 日重复（当月没有这天时按月末）/);
  for (let i = 0; i < 40; i++) click(panel.render(cx), "tf-dmday-dec-" + d.id, cx);
  assert.equal(d.repeat.monthDay, 1);

  // Yearly: anchored on the start date's month and day.
  click(panel.render(cx), "tf-dfreq-" + d.id + "-yearly", cx);
  assert.equal(d.repeat.freq, "yearly");
  root = panel.render(cx);
  const [, month, day] = d.startDate.split("-").map(Number);
  assert.match(textOf(root), new RegExp("每年 " + month + " 月 " + day + " 日"));
  assert.ok(!findById(root, "tf-dmday-inc-" + d.id), "the yearly date is the start date");

  // Start date: a day back, a day forward, and back to today.
  const start = d.startDate;
  click(root, "tf-dstart-dec-" + d.id, cx);
  assert.notEqual(d.startDate, start);
  assert.equal(d.startDate, dayOf(new Date(start + "T12:00:00").getTime() - 86400000));
  click(panel.render(cx), "tf-dstart-inc-" + d.id, cx);
  assert.equal(d.startDate, start);
  click(panel.render(cx), "tf-dstart-dec-" + d.id, cx);
  click(panel.render(cx), "tf-dstart-today-" + d.id, cx);
  assert.equal(d.startDate, today());

  // Collapse with the button, and with Escape.
  click(panel.render(cx), "tf-dedit-close-" + d.id, cx);
  assert.equal(panel.ui.editor, null);
  assert.doesNotMatch(textOf(panel.render(cx)), /重复周期/);
  click(panel.render(cx), "tf-dedit-" + d.id, cx);
  assert.ok(findById(panel.render(cx), "tf-deditor-" + d.id));
  escape(panel, cx);
  assert.equal(panel.ui.editor, null);
  await cleanup();
});

test("dailies: sub-items are checked per day and reset with the daily", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("daily-sub");
  add(panel, cx, "晨间例行");
  const d = panel.state.dailies[0];
  click(panel.render(cx), "tf-dexpand-" + d.id, cx);
  const sub = panel.inputs.get("sub:daily:" + d.id);
  sub.set_value("喝水");
  sub.handlers.submit[0]({}, cx);
  sub.set_value("拉伸");
  sub.handlers.submit[0]({}, cx);
  const [water, stretch] = d.sub.map((s) => s.id);
  assert.equal(d.subDoneDay, null);

  let root = panel.render(cx);
  assert.match(textOf(root), /0\/2/);
  click(root, "tf-dsubcheck-" + d.id + "-" + water, cx);
  assert.equal(d.subDoneDay, today());
  assert.deepEqual(d.subDoneIds, [water]);
  assert.match(textOf(panel.render(cx)), /1\/2/);

  // On another day the same ticks do not count.
  d.subDoneDay = "2000-01-01";
  root = panel.render(cx);
  assert.match(textOf(root), /0\/2/);
  assert.equal(findById(root, "tf-dsubcheck-" + d.id + "-" + water).handlers.click.length, 1, "an unchecked sub-item can be ticked");
  click(root, "tf-dsubcheck-" + d.id + "-" + stretch, cx);
  assert.deepEqual(d.subDoneIds, [stretch]);

  // A daily that is not due locks its sub-items: the list stays, the tick
  // boxes go.
  d.paused = true;
  root = panel.render(cx);
  assert.ok(findById(root, "tf-ddetails-" + d.id), "the checklist is still shown");
  assert.equal(findById(root, "tf-dsubcheck-" + d.id + "-" + water), null, "a locked sub-item has no tick box to press");
  d.paused = false;
  assert.ok(findById(panel.render(cx), "tf-dsubcheck-" + d.id + "-" + water));

  await panel.store.whenSaved();
  const st = await saved();
  assert.deepEqual(st.dailies[0].sub.map((s) => s.text), ["喝水", "拉伸"]);
  assert.deepEqual(st.dailies[0].subDoneIds, [stretch]);
  await cleanup();
});

test("dailies: deleting a linked daily remembers its remote id", async () => {
  const day = today();
  const repeat = { freq: "daily", every: 1, days: [true, true, true, true, true, true, true], monthDay: Number(day.slice(8, 10)) };
  const state = {
    version: 3,
    dailies: [
      {
        id: "d_link",
        text: "同步每日",
        note: "",
        createdAt: 1,
        startDate: day,
        paused: false,
        repeat,
        doneDays: [],
        sub: [],
        subDoneDay: null,
        subDoneIds: [],
        habitica: {
          id: "task_daily_1",
          syncedAt: 1,
          snapshot: { text: "同步每日", note: "", startDate: day, repeat, doneDay: day, done: false },
        },
      },
    ],
    habitica: { lastSyncAt: 5, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: [] },
  };
  const { panel, cx, cleanup } = await bootPanel("delete-linked-daily", { state });
  click(panel.render(cx), "tf-ddel-d_link", cx);
  assert.deepEqual(panel.state.habitica.ignored, ["task_daily_1"]);
  assert.equal(panel.state.habitica.lastSyncAt, 5);
  await cleanup();
});

test("dailies: a note is saved when its field is left", async () => {
  const { panel, cx, cleanup } = await bootPanel("daily-note");
  add(panel, cx, "读书");
  const d = panel.state.dailies[0];
  click(panel.render(cx), "tf-dexpand-" + d.id, cx);
  const note = panel.inputs.get("note:daily:" + d.id);
  note.set_value("  第 3 章 ");
  note.focus();
  note.blur();
  runAfterTimers(cx);
  assert.equal(d.note, "第 3 章");
  await cleanup();
});
