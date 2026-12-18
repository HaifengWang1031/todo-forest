// The todo list end to end: adding, ticking, reordering, renaming, the note
// and sub-items, deleting, and taking a deletion back.
import test from "node:test";
import assert from "node:assert/strict";
import { bootPanel, callVal, click, findById, runAfterTimers, textOf } from "./helpers.mjs";

const add = (panel, cx, text) => {
  panel.input.set_value(text);
  panel.input.handlers.submit[0]({}, cx);
};
const ids = (panel) => panel.state.todos.map((t) => t.id);
const textById = (panel, id) => panel.state.todos.find((t) => t.id === id).text;

test("todo controls expose accessible labels", async () => {
  const { panel, cx, cleanup } = await bootPanel("a11y-todos");
  add(panel, cx, "写周报");
  const id = ids(panel)[0];
  let root = panel.render(cx);
  assert.equal(callVal(findById(root, "tf-check-" + id), "accessibility_label"), "写周报");
  const del = findById(root, "tf-del-" + id);
  assert.equal(callVal(del, "accessibility_label"), "删除");
  assert.equal(del.tooltipText, "删除");
  click(root, "tf-expand-" + id, cx);
  const subInput = panel.inputs.get("sub:todo:" + id);
  subInput.set_value("发邮件");
  subInput.handlers.submit[0]({}, cx);
  root = panel.render(cx);
  const subId = panel.state.todos[0].sub[0].id;
  assert.equal(callVal(findById(root, "tf-subcheck-" + id + "-" + subId), "accessibility_label"), "发邮件");
  await cleanup();
});

test("todos: add, tick, reorder, and clear the done ones", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("todos");
  let root = panel.render(cx);
  assert.match(textOf(root), /还没有待办，先添加一条吧/);

  add(panel, cx, "写周报");
  add(panel, cx, "  跑步   30 分钟  ");
  add(panel, cx, "读书");
  assert.deepEqual(panel.state.todos.map((t) => t.text), ["读书", "跑步 30 分钟", "写周报"]);
  const [read, run, report] = ids(panel);

  // An empty submit adds nothing and keeps the caret in the input.
  add(panel, cx, "   ");
  assert.equal(panel.state.todos.length, 3);
  assert.equal(panel.input.value(), "   ", "an empty submit leaves what was typed alone");
  assert.equal(panel.input.focused, true);

  root = panel.render(cx);
  assert.match(textOf(root), /3 项未完成/);
  assert.ok(!findById(root, "tf-up-" + read), "the first row has nothing above it");
  assert.ok(!findById(root, "tf-down-" + report), "the last row has nothing below it");

  // Up and down move a row among the open todos.
  click(root, "tf-up-" + run, cx);
  assert.deepEqual(ids(panel), [run, read, report]);
  click(panel.render(cx), "tf-down-" + run, cx);
  assert.deepEqual(ids(panel), [read, run, report]);

  // Ticking moves a todo to the done list, which starts folded.
  click(panel.render(cx), "tf-check-" + run, cx);
  assert.equal(panel.state.todos.find((t) => t.id === run).done, true);
  root = panel.render(cx);
  assert.match(textOf(root), /2 项未完成/);
  assert.ok(!findById(root, "tf-todo-" + run), "a done todo is not in the open list");
  assert.match(textOf(root), /▸ 已完成 \(1\)/);
  assert.ok(!findById(root, "tf-clear-done"));

  click(root, "tf-done-toggle", cx);
  root = panel.render(cx);
  assert.match(textOf(root), /▾ 已完成 \(1\)/);
  assert.ok(findById(root, "tf-todo-" + run));
  assert.ok(!findById(root, "tf-play-" + run), "a done todo cannot start a session");
  assert.match(textOf(root), /跑步 30 分钟/);

  // Clearing the done ones can be taken back.
  click(root, "tf-clear-done", cx);
  assert.deepEqual(ids(panel), [read, report]);
  root = panel.render(cx);
  assert.match(textOf(root), /已清空 1 条已完成/);
  assert.ok(findById(root, "tf-undo"));
  click(root, "tf-undo", cx);
  assert.deepEqual(ids(panel), [read, run, report]);
  assert.equal(panel.state.todos.find((t) => t.id === run).done, true);
  assert.ok(!findById(panel.render(cx), "tf-undo"), "the offer is used up");

  await panel.store.whenSaved();
  const st = await saved();
  assert.deepEqual(st.todos.map((t) => t.text), ["读书", "跑步 30 分钟", "写周报"]);
  assert.equal(st.todos[1].done, true);
  await cleanup();
});

test("clearing done todos releases the inputs of the removed rows", async () => {
  const { panel, cx, cleanup } = await bootPanel("cleardone-inputs");
  add(panel, cx, "写周报");
  const id = ids(panel)[0];
  click(panel.render(cx), "tf-expand-" + id, cx);
  const note = panel.inputs.get("note:todo:" + id);
  const sub = panel.inputs.get("sub:todo:" + id);
  assert.ok(note && sub);
  click(panel.render(cx), "tf-check-" + id, cx);
  assert.equal(panel.state.todos[0].done, true);
  click(panel.render(cx), "tf-done-toggle", cx);
  click(panel.render(cx), "tf-clear-done", cx);
  assert.equal(panel.state.todos.length, 0);
  assert.equal(panel.inputs.has("note:todo:" + id), false);
  assert.equal(panel.inputs.has("sub:todo:" + id), false);
  assert.equal(note.released, true);
  assert.equal(sub.released, true);
  await cleanup();
});

test("todos: clicking a title renames it; Enter saves, Escape cancels, a click away saves", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("rename");
  add(panel, cx, "写周报");
  const id = ids(panel)[0];
  let root = panel.render(cx);
  assert.equal(findById(root, "tf-text-" + id).tooltipText, "点击改名 · 回车保存 · Esc 取消");

  // Escape leaves the name alone and frees the input.
  click(root, "tf-text-" + id, cx);
  assert.deepEqual(panel.ui.renaming, { kind: "todo", id });
  let field = panel.inputs.get("rename:todo:" + id);
  assert.equal(field.value(), "写周报");
  assert.equal(field.focused, true);
  field.set_value("别的名字");
  root = panel.render(cx);
  assert.ok(findById(root, "tf-rename-" + id), "the row shows the rename field");
  assert.ok(!findById(root, "tf-text-" + id));
  const before = cx.stopped;
  findById(root, "tf-root").handlers.keyDown[0]({ keystroke: "escape" }, cx);
  assert.equal(cx.stopped, before + 1, "Escape is consumed");
  assert.equal(panel.ui.renaming, null);
  assert.equal(field.released, true);
  assert.equal(textById(panel, id), "写周报");
  assert.ok(findById(panel.render(cx), "tf-text-" + id));

  // Enter saves and offers the old name back.
  click(panel.render(cx), "tf-text-" + id, cx);
  field = panel.inputs.get("rename:todo:" + id);
  field.set_value("  写   周报  ");
  field.handlers.submit[0]({}, cx);
  assert.equal(textById(panel, id), "写 周报");
  assert.equal(panel.ui.renaming, null);
  root = panel.render(cx);
  assert.match(textOf(root), /已改名为「写 周报」/);
  click(root, "tf-undo", cx);
  assert.equal(textById(panel, id), "写周报");

  // Clicking elsewhere commits what was typed, unless Escape got there first.
  click(panel.render(cx), "tf-text-" + id, cx);
  field = panel.inputs.get("rename:todo:" + id);
  field.set_value("周报定稿");
  field.blur();
  findById(panel.render(cx), "tf-root").handlers.keyDown[0]({ keystroke: "escape" }, cx);
  runAfterTimers(cx);
  assert.equal(textById(panel, id), "写周报", "Escape in the same moment wins over the blur");

  click(panel.render(cx), "tf-text-" + id, cx);
  field = panel.inputs.get("rename:todo:" + id);
  field.set_value("周报定稿");
  field.blur();
  runAfterTimers(cx);
  assert.equal(textById(panel, id), "周报定稿");

  // An unchanged or empty name is not a change.
  click(panel.render(cx), "tf-text-" + id, cx);
  field = panel.inputs.get("rename:todo:" + id);
  field.set_value("   ");
  field.handlers.submit[0]({}, cx);
  assert.equal(textById(panel, id), "周报定稿");
  assert.equal(panel.undo.current().label, "已改名为「周报定稿」", "the empty name added no undo entry");

  await panel.store.whenSaved();
  assert.equal((await saved()).todos[0].text, "周报定稿");
  await cleanup();
});

test("todos: the details panel holds a note and a checklist", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("details");
  add(panel, cx, "准备旅行");
  const id = ids(panel)[0];
  let root = panel.render(cx);
  assert.ok(!findById(root, "tf-details-" + id));

  click(root, "tf-expand-" + id, cx);
  root = panel.render(cx);
  assert.ok(findById(root, "tf-details-" + id));
  const note = panel.inputs.get("note:todo:" + id);
  const sub = panel.inputs.get("sub:todo:" + id);
  assert.equal(note.value(), "");
  assert.equal(note.opts.placeholder, "备注");
  assert.equal(sub.opts.placeholder, "添加子项，回车保存");

  // A note is saved when Enter is pressed, or when the field is left.
  note.set_value("  周六出发 ");
  note.handlers.submit[0]({}, cx);
  assert.equal(panel.state.todos[0].note, "周六出发");
  note.set_value("周六早上出发");
  note.focus();
  note.blur();
  runAfterTimers(cx);
  assert.equal(panel.state.todos[0].note, "周六早上出发");

  // Sub-items are added with Enter, and the field empties and keeps focus.
  sub.set_value("订票");
  sub.handlers.submit[0]({}, cx);
  sub.set_value("打包");
  sub.handlers.submit[0]({}, cx);
  sub.set_value("   ");
  sub.handlers.submit[0]({}, cx);
  assert.deepEqual(panel.state.todos[0].sub.map((s) => s.text), ["订票", "打包"]);
  assert.equal(sub.value(), "");
  assert.equal(sub.focused, true);
  const [a, b] = panel.state.todos[0].sub.map((s) => s.id);

  root = panel.render(cx);
  assert.match(textOf(root), /0\/2/);
  click(root, "tf-subcheck-" + id + "-" + a, cx);
  assert.equal(panel.state.todos[0].sub[0].done, true);
  root = panel.render(cx);
  assert.match(textOf(root), /1\/2/);
  assert.ok(findById(root, "tf-subdel-" + id + "-" + b));

  // Deleting a sub-item can be taken back; the undo closes the transient panels.
  click(root, "tf-subdel-" + id + "-" + b, cx);
  assert.deepEqual(panel.state.todos[0].sub.map((s) => s.text), ["订票"]);
  assert.match(textOf(panel.render(cx)), /已删除子项「打包」/);
  click(panel.render(cx), "tf-undo", cx);
  assert.deepEqual(panel.state.todos[0].sub.map((s) => s.text), ["订票", "打包"]);
  assert.equal(note.released, true);
  assert.equal(sub.released, true);
  assert.ok(!findById(panel.render(cx), "tf-details-" + id));

  // Opening it again makes fresh inputs that already hold the saved note.
  click(panel.render(cx), "tf-expand-" + id, cx);
  const reopened = panel.inputs.get("note:todo:" + id);
  assert.notEqual(reopened, note);
  assert.equal(reopened.value(), "周六早上出发");

  // Collapsing frees the inputs; the data stays.
  click(panel.render(cx), "tf-expand-" + id, cx);
  assert.equal(reopened.released, true);
  assert.ok(!findById(panel.render(cx), "tf-details-" + id));
  assert.equal(panel.state.todos[0].note, "周六早上出发");
  assert.equal(panel.state.todos[0].sub.length, 2);

  await panel.store.whenSaved();
  const st = await saved();
  assert.equal(st.todos[0].note, "周六早上出发");
  assert.deepEqual(st.todos[0].sub.map((s) => [s.text, s.done]), [["订票", true], ["打包", false]]);
  await cleanup();
});

test("todos: deleting one can be taken back, and the offer lapses", async () => {
  const { panel, cx, cleanup } = await bootPanel("delete");
  add(panel, cx, "写周报");
  add(panel, cx, "读书");
  const [read, report] = ids(panel);

  // An expanded item's inputs go with it.
  click(panel.render(cx), "tf-expand-" + read, cx);
  const sub = panel.inputs.get("sub:todo:" + read);
  click(panel.render(cx), "tf-del-" + read, cx);
  assert.deepEqual(ids(panel), [report]);
  assert.equal(sub.released, true);
  assert.equal(panel.ui.expanded["todo:" + read], undefined);
  let root = panel.render(cx);
  assert.match(textOf(root), /已删除待办「读书」/);

  click(root, "tf-undo", cx);
  assert.deepEqual(ids(panel), [read, report]);
  assert.equal(textById(panel, read), "读书");
  assert.ok(!panel.ui.expanded["todo:" + read], "the restored todo comes back folded");

  // The offer lasts twelve seconds.
  click(panel.render(cx), "tf-del-" + report, cx);
  assert.ok(panel.undo.current());
  panel.undo.push(panel.state, "x", Date.now() - 13000);
  assert.equal(panel.undo.current(), null);
  assert.ok(!findById(panel.render(cx), "tf-banner-undo"));
  await cleanup();
});

test("todos: deleting or clearing a linked todo remembers its remote id across undo", async () => {
  const state = {
    version: 3,
    todos: [
      {
        id: "t_open",
        text: "同步待办",
        note: "",
        sub: [],
        done: false,
        createdAt: 1,
        doneAt: null,
        habitica: { id: "task_open_1", syncedAt: 1, snapshot: { text: "同步待办", note: "", done: false, subs: [] } },
      },
      {
        id: "t_done",
        text: "已完成同步",
        note: "",
        sub: [],
        done: true,
        createdAt: 1,
        doneAt: 2,
        habitica: { id: "task_done_2", syncedAt: 1, snapshot: { text: "已完成同步", note: "", done: true, subs: [] } },
      },
    ],
    habitica: { lastSyncAt: 5, lastError: null, blockedUntil: 0, timezoneOffset: 0, ignored: [] },
  };
  const { panel, cx, cleanup } = await bootPanel("delete-linked", { state });
  assert.deepEqual(panel.state.habitica.ignored, []);
  click(panel.render(cx), "tf-del-t_open", cx);
  assert.deepEqual(panel.state.habitica.ignored, ["task_open_1"]);

  click(panel.render(cx), "tf-undo", cx);
  assert.ok(panel.state.todos.some((t) => t.id === "t_open" && t.habitica.id === "task_open_1"));
  assert.deepEqual(panel.state.habitica.ignored, [], "undo frees the tombstone so the restored todo stays linked");
  assert.equal(panel.state.habitica.lastSyncAt, 5);

  click(panel.render(cx), "tf-done-toggle", cx);
  click(panel.render(cx), "tf-clear-done", cx);
  assert.equal(panel.state.todos.some((t) => t.id === "t_done"), false);
  assert.ok(panel.state.habitica.ignored.includes("task_done_2"));
  await cleanup();
});

test("todos: the undo banner disappears by itself when its timer fires", async () => {
  const { panel, cx, cleanup } = await bootPanel("undo-timer");
  add(panel, cx, "读书");
  click(panel.render(cx), "tf-del-" + ids(panel)[0], cx);
  const before = cx.notifies;
  const timers = cx.timers.filter((t) => t.kind === "after" && t.ms === 12000);
  assert.equal(timers.length, 1, "one expiry timer per undoable change");
  // It only repaints when the offer has actually lapsed.
  panel.undo.push(panel.state, "x", Date.now());
  timers[0].fn(cx);
  assert.equal(cx.notifies, before);
  panel.undo.push(panel.state, "x", Date.now() - 13000);
  timers[0].fn(cx);
  assert.equal(cx.notifies, before + 1);
  await cleanup();
});
