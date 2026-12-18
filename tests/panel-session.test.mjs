// The timer end to end, with the real mod files and a mock host: the dial, a
// focus session from start to finish, the break, and what a restart does
// with a timer that was still running.
import test from "node:test";
import assert from "node:assert/strict";
import { bootPanel, callVal, click, dayKey, findById, imagePaths, pointerEvent, textOf } from "./helpers.mjs";

test("dial: click focuses the dial, arrow keys adjust minutes, and it carries an accessible label", async () => {
  const { panel, cx, saved, cleanup } = await bootPanel("dial-keys");
  const bounds = { x: 900, y: 140, width: 176, height: 176 };
  let root = panel.render(cx);
  assert.match(textOf(root), /拖动圆点调节；点击圆盘后可用方向键/);
  let dialEl = findById(root, "tf-dial");
  assert.equal(callVal(dialEl, "accessibility_label"), "专注时长 25 分钟；点击圆盘后可用方向键调节");
  assert.equal(callVal(dialEl, "border_color"), "color:border", "the dial has no focus ring before it is clicked");
  assert.equal(callVal(dialEl, "track_focus"), panel.dialFocus, "the dial tracks the panel's focus handle");
  assert.equal(cx.focusedHandle, undefined, "the panel does not grab the keyboard on its own");

  // A press in the centre dead zone focuses the ring without changing minutes.
  dialEl.handlers.mouseDown.left(pointerEvent(bounds, 0, 0), cx);
  assert.equal(panel.dialFocus.is_focused(), true);
  assert.equal(cx.focusedHandle, panel.dialFocus);
  assert.equal(panel.minutes, 25);
  dialEl = findById(panel.render(cx), "tf-dial");
  assert.equal(callVal(dialEl, "border_color"), "color:accent", "the focused dial shows an accent ring");

  const key = (k) => findById(panel.render(cx), "tf-dial").handlers.keyDown[0]({ keystroke: k }, cx);
  key("right");
  assert.equal(panel.minutes, 30);
  key("right");
  assert.equal(panel.minutes, 35);
  key("left");
  assert.equal(panel.minutes, 30);
  await panel.store.whenSaved();
  assert.equal((await saved()).settings.lastMinutes, 30);
  for (let i = 0; i < 40; i++) key("right");
  assert.equal(panel.minutes, 180);
  root = panel.render(cx);
  assert.equal(callVal(findById(root, "tf-dial"), "accessibility_label"), "专注时长 180 分钟；点击圆盘后可用方向键调节");
  assert.match(textOf(root), /180:00/);
  // The root only handles Escape; arrows are not a global shortcut.
  const rootKey = findById(panel.render(cx), "tf-root").handlers.keyDown[0];
  rootKey({ keystroke: "left" }, cx);
  assert.equal(panel.minutes, 180);
  await cleanup();
});

test("dial: a synthetic drag turns the dial, repaints, and saves the minutes", async () => {
  const { panel, cx, g, saved, cleanup } = await bootPanel("dial");
  assert.equal(panel.minutes, 25);
  const bounds = { x: 900, y: 140, width: 176, height: 176 };
  let dial = findById(panel.render(cx), "tf-dial");
  assert.equal(dial.handlers.winMove.length, 1, "window mouse move observer is registered on the dial");

  // Grab the knob at 65 minutes (120 degrees) with a left press on the ring.
  dial.handlers.mouseDown.left(pointerEvent(bounds, 120, 79), cx);
  assert.equal(panel.minutes, 65);

  // Drag to 50 minutes (90 degrees) with the pointer far outside the dial box:
  // window mouse move keeps tracking using local_position against the bounds.
  dial = findById(panel.render(cx), "tf-dial");
  dial.handlers.winMove[0](pointerEvent(bounds, 90, 240, { pressed_button: "left" }), cx);
  assert.equal(panel.minutes, 50);

  let root = panel.render(cx);
  dial = findById(root, "tf-dial");
  assert.match(textOf(root), /50:00/);
  assert.match(textOf(root), /大树 · 50 分钟/);
  assert.ok(imagePaths(root).includes("mods/todo-forest/art/plant-tree.svg"), "50 minutes shows the big specimen tree");
  // 50 minutes is stop 9 -> 90 degrees: 10 lit ticks, knob at (158, 79).
  assert.equal(
    dial._children.filter((c) => c && typeof c === "object" && callVal(c, "size") === 5).length,
    10,
  );
  const knob = dial._children.find((c) => c && typeof c === "object" && callVal(c, "size") === 18);
  assert.ok(knob, "knob element");
  assert.ok(Math.abs(callVal(knob, "left") - 158) < 1e-9, "knob x follows 90 degrees");
  assert.ok(Math.abs(callVal(knob, "top") - 79) < 1e-9, "knob y follows 90 degrees");

  // Release anywhere in the window commits lastMinutes to state.json.
  dial.handlers.winUp.left(pointerEvent(bounds, 90, 240), cx);
  assert.equal(panel.dial.drag, false);
  await panel.store.whenSaved();
  assert.equal((await saved()).settings.lastMinutes, 50);

  // A press inside the dead zone around the tree changes nothing.
  dial = findById(panel.render(cx), "tf-dial");
  dial.handlers.mouseDown.left(pointerEvent(bounds, 0, 2), cx);
  assert.equal(panel.minutes, 50);

  // Max stop: 350 degrees is 180 minutes; dragging further clockwise across
  // 12 o'clock keeps the dial at 180 instead of wrapping to 5.
  dial.handlers.mouseDown.left(pointerEvent(bounds, 350, 79), cx);
  assert.equal(panel.minutes, 180);
  dial.handlers.winMove[0](pointerEvent(bounds, 356, 79, { pressed_button: "left" }), cx);
  assert.equal(panel.minutes, 180, "180 minutes is a hard stop");
  dial.handlers.winMove[0](pointerEvent(bounds, 10, 79, { pressed_button: "left" }), cx);
  assert.equal(panel.minutes, 180, "passing 12 o'clock does not wrap");
  root = panel.render(cx);
  assert.match(textOf(root), /180:00/);
  assert.match(textOf(root), /古树 · 180 分钟/);
  assert.ok(imagePaths(root).includes("mods/todo-forest/art/plant-ancient.svg"), "180 minutes shows the ancient specimen");
  // Turning back counter-clockwise moves again.
  dial.handlers.winMove[0](pointerEvent(bounds, 300, 79, { pressed_button: "left" }), cx);
  assert.equal(panel.minutes, 145);
  dial.handlers.winUp.left(pointerEvent(bounds, 300, 79), cx);
  await panel.store.whenSaved();
  assert.equal((await saved()).settings.lastMinutes, 145);

  // Min stop: 0 degrees is 5 minutes; dragging counter-clockwise past 12
  // stays at 5 instead of wrapping to 180.
  dial = findById(panel.render(cx), "tf-dial");
  dial.handlers.mouseDown.left(pointerEvent(bounds, 0, 79), cx);
  assert.equal(panel.minutes, 5);
  dial.handlers.winMove[0](pointerEvent(bounds, 356, 79, { pressed_button: "left" }), cx);
  assert.equal(panel.minutes, 5, "5 minutes is a hard stop");
  dial.handlers.winMove[0](pointerEvent(bounds, 270, 79, { pressed_button: "left" }), cx);
  assert.equal(panel.minutes, 5);
  root = panel.render(cx);
  assert.match(textOf(root), /05:00/);
  assert.match(textOf(root), /幼苗 · 5 分钟/);
  assert.ok(imagePaths(root).includes("mods/todo-forest/art/plant-seedling.svg"), "5 minutes shows the seedling");
  dial.handlers.winUp.left(pointerEvent(bounds, 270, 79), cx);
  await panel.store.whenSaved();
  assert.equal((await saved()).settings.lastMinutes, 5);

  // Mid-range stop switches to the sapling specimen.
  dial = findById(panel.render(cx), "tf-dial");
  dial.handlers.mouseDown.left(pointerEvent(bounds, 50, 79), cx);
  assert.equal(panel.minutes, 30);
  assert.ok(imagePaths(panel.render(cx)).includes("mods/todo-forest/art/plant-sapling.svg"), "30 minutes shows the sapling");
  dial.handlers.winUp.left(pointerEvent(bounds, 50, 79), cx);
  await panel.store.whenSaved();

  // If the button is no longer held on a window move, the drag commits and stops.
  dial = findById(panel.render(cx), "tf-dial");
  dial.handlers.mouseDown.left(pointerEvent(bounds, 120, 79), cx);
  assert.equal(panel.minutes, 65);
  dial.handlers.winMove[0](pointerEvent(bounds, 90, 79), cx);
  assert.equal(panel.minutes, 65, "a release seen on mouse move keeps the last value");
  assert.equal(panel.dial.drag, false);
  await panel.store.whenSaved();
  assert.equal((await saved()).settings.lastMinutes, 65);
  assert.equal(g.notifications.length, 0, "no timer notifications");
  await cleanup();
});

test("a focus session grows the tree, offers to tick the bound todo, then rests", async () => {
  const { panel, cx, g, saved, cleanup } = await bootPanel("focus");
  panel.input.set_value("写周报");
  panel.input.handlers.submit[0]({}, cx);
  const todo = panel.state.todos[0];
  let root = panel.render(cx);
  click(root, "tf-play-" + todo.id, cx);
  assert.equal(panel.state.active.kind, "focus");
  assert.equal(panel.state.active.todoId, todo.id);
  root = panel.render(cx);
  assert.match(textOf(root), /为「写周报」专注/);
  assert.match(textOf(root), /放弃会枯萎/);
  assert.ok(findById(root, "tf-giveup"));
  assert.ok(!findById(root, "tf-dial"), "the dial gives way to the running session");
  assert.ok(!findById(root, "tf-start"));

  // Let it finish on the next tick.
  panel.state.active.endsAt = Date.now() - 1;
  panel.tick(cx);
  assert.equal(panel.state.active, null);
  assert.equal(panel.state.pendingTodoId, todo.id);
  root = panel.render(cx);
  assert.match(textOf(root), /长成了！/);
  assert.match(textOf(root), /完成待办：写周报/);
  assert.match(textOf(root), /休息 5 分钟/);
  const note = g.notifications.at(-1);
  assert.equal(note.title, "专注完成 🌳");
  assert.equal(note.action?.name, "todo-forest.complete-pending");
  assert.match(note.body, /写周报/);
  assert.ok(g.sounds.includes("done"));

  // Tick the todo off from the done card.
  click(root, "tf-done-todo", cx);
  assert.equal(todo.done, true);
  assert.equal(panel.state.pendingTodoId, null);
  root = panel.render(cx);
  assert.ok(!findById(root, "tf-done-todo"), "nothing left to complete");
  assert.match(textOf(root), /今日森林/);
  assert.match(textOf(root), /1 棵 · 25 分钟/);

  // Rest, then skip it.
  click(root, "tf-rest", cx);
  assert.equal(panel.state.active.kind, "break");
  root = panel.render(cx);
  assert.match(textOf(root), /歇息中/);
  assert.match(textOf(root), /休息不长树/);
  click(root, "tf-skip-break", cx);
  assert.equal(panel.state.active, null);
  assert.equal(g.notifications.length, 1, "skipping the rest is silent");

  // "再种一棵" drops the done card without touching the state.
  panel.ui.doneCard = { session: panel.state.sessions[0] };
  click(panel.render(cx), "tf-again", cx);
  assert.equal(panel.ui.doneCard, null);
  assert.ok(findById(panel.render(cx), "tf-dial"));

  await panel.store.whenSaved();
  const st = await saved();
  assert.equal(st.todos[0].done, true);
  assert.equal(typeof st.todos[0].doneAt, "number");
  assert.equal(st.sessions.length, 1);
  assert.equal(st.sessions[0].result, "grown");
  assert.equal(st.sessions[0].minutes, 25);
  assert.equal(st.sessions[0].todoText, "写周报");
  assert.equal(st.totals.trees, 1);
  assert.equal(st.totals.minutes, 25);
  assert.equal(st.streak.current, 1);
  await cleanup();
});

test("giving up asks first, and withers the tree in the default mode", async () => {
  const { panel, cx, g, cleanup } = await bootPanel("giveup");
  click(panel.render(cx), "tf-start", cx);
  assert.equal(panel.state.active.kind, "focus");
  click(panel.render(cx), "tf-giveup", cx);
  let root = panel.render(cx);
  assert.match(textOf(root), /放弃会让小树枯萎，确定？/);
  click(root, "tf-giveup-no", cx);
  assert.equal(panel.state.active.kind, "focus", "keeping going leaves the session running");
  assert.ok(!findById(panel.render(cx), "tf-giveup-yes"));

  click(panel.render(cx), "tf-giveup", cx);
  click(panel.render(cx), "tf-giveup-yes", cx);
  assert.equal(panel.state.active, null);
  const session = panel.state.sessions.at(-1);
  assert.equal(session.result, "withered");
  assert.equal(session.cause, "gave-up");
  assert.equal(session.minutes, 0);
  assert.equal(panel.state.totals.withered, 1);
  assert.equal(panel.state.totals.trees, 0);
  assert.equal(g.notifications.at(-1).title, "小树枯萎了 🥀");
  assert.match(g.notifications.at(-1).body, /放弃/);
  assert.ok(g.sounds.includes("blocked"));
  await cleanup();
});

test("in no-wither mode giving up only cancels the round", async () => {
  const { panel, cx, g, cleanup } = await bootPanel("nowither", { state: { settings: { mode: "none" } } });
  click(panel.render(cx), "tf-start", cx);
  click(panel.render(cx), "tf-giveup", cx);
  assert.match(textOf(panel.render(cx)), /取消这一轮？不会计入森林。/);
  click(panel.render(cx), "tf-giveup-yes", cx);
  assert.equal(panel.state.active, null);
  assert.equal(panel.state.sessions.length, 0);
  assert.equal(g.notifications.at(-1).title, "已取消本轮");
  assert.ok(!g.sounds.includes("blocked"));
  await cleanup();
});

test("leave mode withers the tree when the window loses focus, but not after a sleep gap", async () => {
  const { panel, cx, g, cleanup } = await bootPanel("leave", { state: { settings: { mode: "leave" } } });
  click(panel.render(cx), "tf-start", cx);
  g.window = { active: false, visible: true };
  panel.tick(cx);
  assert.equal(panel.state.active, null);
  assert.equal(panel.state.sessions.at(-1).cause, "left");
  assert.match(g.notifications.at(-1).body, /离开/);

  // A tick gap longer than the sleep limit is the machine sleeping, not leaving.
  click(panel.render(cx), "tf-start", cx);
  panel.lastTickAt = Date.now() - 60000;
  panel.tick(cx);
  assert.equal(panel.state.active.kind, "focus");
  panel.tick(cx);
  assert.equal(panel.state.active, null, "the next ordinary tick sees the window is away");
  assert.equal(panel.state.sessions.length, 2);
  await cleanup();
});

test("a break that ends by itself says so", async () => {
  const { panel, cx, g, cleanup } = await bootPanel("break");
  click(panel.render(cx), "tf-start", cx);
  panel.state.active.endsAt = Date.now() - 1;
  panel.tick(cx);
  click(panel.render(cx), "tf-rest", cx);
  panel.state.active.endsAt = Date.now() - 1;
  panel.tick(cx);
  assert.equal(panel.state.active, null);
  assert.equal(g.notifications.at(-1).title, "休息结束");
  await cleanup();
});

test("a timer still running at restart is recovered", async () => {
  const now = Date.now();
  const running = (extra = {}) => ({
    id: "s1",
    kind: "focus",
    startedAt: now - 3600000,
    endsAt: now + 600000,
    plannedMinutes: 60,
    todoId: null,
    todoText: null,
    tier: "ancient",
    lastSeenAt: now - 3600000,
    ...extra,
  });

  // It finished while the app was closed: the tree grew.
  const grown = await bootPanel("recover-grow", { state: { active: running({ endsAt: now - 1000 }) } });
  assert.equal(grown.panel.state.active, null);
  assert.equal(grown.panel.state.sessions.length, 1);
  assert.equal(grown.panel.state.sessions[0].result, "grown");
  assert.equal(grown.panel.state.sessions[0].minutes, 60);
  assert.equal(grown.panel.state.totals.trees, 1);
  await grown.cleanup();

  // It is still running: carry on.
  const live = await bootPanel("recover-run", { state: { active: running() } });
  assert.equal(live.panel.state.active.kind, "focus");
  assert.match(textOf(live.panel.render(live.cx)), /10:00/);
  assert.match(textOf(live.panel.render(live.cx)), /古树 · 60 分钟/);
  await live.cleanup();

  // Leave mode, and nothing has been seen for a long time: it withered.
  const left = await bootPanel("recover-left", {
    state: { settings: { mode: "leave" }, active: running({ lastSeenAt: now - 60000 }) },
  });
  assert.equal(left.panel.state.active, null);
  assert.equal(left.panel.state.sessions[0].result, "withered");
  assert.equal(left.panel.state.sessions[0].cause, "left");
  await left.cleanup();

  // A break that ran out is simply over.
  const rested = await bootPanel("recover-break", {
    state: { active: { id: "b1", kind: "break", startedAt: now - 600000, endsAt: now - 1000, minutes: 5 } },
  });
  assert.equal(rested.panel.state.active, null);
  assert.equal(rested.panel.state.sessions.length, 0);
  await rested.cleanup();
});

test("a focus that finished while the app was closed is filed under its end day", async () => {
  const now = Date.now();
  const endedAt = now - 2 * 86400000;
  const { panel, cleanup } = await bootPanel("recover-day", {
    state: {
      active: {
        id: "s_old",
        kind: "focus",
        startedAt: endedAt - 25 * 60000,
        endsAt: endedAt,
        plannedMinutes: 25,
        todoId: null,
        todoText: null,
        tier: "sapling",
        lastSeenAt: endedAt - 25 * 60000,
      },
    },
  });
  assert.equal(panel.state.sessions.length, 1);
  assert.equal(panel.state.sessions[0].date, dayKey(-2), "the day the focus actually ended");
  assert.equal(panel.state.sessions[0].endedAt, endedAt);
  assert.equal(panel.state.streak.lastDay, dayKey(-2));
  await cleanup();
});

test("leave mode recovery files the withered tree on the day it was last seen", async () => {
  const now = Date.now();
  const seenAt = now - 2 * 86400000;
  const { panel, cleanup } = await bootPanel("recover-left-day", {
    state: {
      settings: { mode: "leave" },
      active: {
        id: "s_left",
        kind: "focus",
        startedAt: seenAt - 600000,
        endsAt: now + 600000,
        plannedMinutes: 25,
        todoId: null,
        todoText: null,
        tier: "sapling",
        lastSeenAt: seenAt,
      },
    },
  });
  assert.equal(panel.state.sessions.length, 1);
  assert.equal(panel.state.sessions[0].result, "withered");
  assert.equal(panel.state.sessions[0].cause, "left");
  assert.equal(panel.state.sessions[0].date, dayKey(-2));
  assert.equal(panel.state.sessions[0].endedAt, seenAt);
  await cleanup();
});

test("leave mode throttles heartbeat saves instead of writing the state every 5 seconds", async () => {
  const { panel, cx, g, cleanup } = await bootPanel("leave-save", { state: { settings: { mode: "leave" } } });
  const realNow = Date.now;
  let clock = realNow();
  try {
    Date.now = () => clock;
    click(panel.render(cx), "tf-start", cx);
    await panel.store.whenSaved();
    const writtenAfterStart = g.writes;
    // 60 seconds of 1s ticks: lastSeenAt moves every 5s in memory, but the
    // state file is only written once per HEARTBEAT_SAVE_MS (15s).
    for (let i = 0; i < 60; i++) {
      clock += 1000;
      panel.tick(cx);
    }
    await panel.store.whenSaved();
    assert.equal(panel.state.active.lastSeenAt, clock, "the in-memory heartbeat still follows every tick");
    assert.ok(panel.state.active.lastSeenAt - (clock - 5000) <= 5000);
    assert.ok(g.writes - writtenAfterStart <= 4, "60s wrote " + (g.writes - writtenAfterStart) + " times");
    assert.ok(panel.heartbeatSaveAt > 0);
  } finally {
    Date.now = realNow;
  }
  await cleanup();
});
