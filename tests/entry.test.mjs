// Entry-point tests: main.js picks the toggle or panel view from the host
// props (with initial props as fallback), forwards render/close to that view,
// and the element mock's declaration guard stays active through its frozen
// method-name snapshot even when gpui-kit.d.ts is not present (CI/clone).
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { click, makeCx, resetMock, tempHome, waitFor } from "./helpers.mjs";
import { createElement, declarationGuard } from "./mocks/element.mjs";

const TodoForest = (await import("../main.js")).default;
const Panel = (await import("../src/app/panel.js")).default;
const Toggle = (await import("../src/app/toggle.js")).default;

test("main: props role toggle selects Toggle and renders through it", async () => {
  const home = await tempHome("tf-entry-toggle-");
  const g = resetMock(home);
  g.props = { role: "toggle" };
  try {
    const app = new TodoForest();
    const cx = makeCx();
    app.init(null, cx);
    assert.ok(app.view instanceof Toggle);
    const tree = app.render(cx);
    assert.equal(tree.tag, "h_flex");
    assert.equal(g.layout.children[0].hidden, false);
    click(tree, "tf-toggle", cx);
    assert.equal(g.layout.children[0].hidden, true);
    await app.close(cx);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("main: panel role selects Panel and forwards render/close with cx", async () => {
  const home = await tempHome("tf-entry-panel-");
  const g = resetMock(home);
  g.props = null;
  try {
    const app = new TodoForest();
    const cx = makeCx();
    app.init({ role: "panel" }, cx);
    assert.ok(app.view instanceof Panel);
    await waitFor(() => !app.view.loading);
    let rendered = null;
    let closed = null;
    app.view.render = (c) => {
      rendered = c;
      return { marker: "panel" };
    };
    app.view.close = async (c) => {
      closed = c;
    };
    assert.deepEqual(app.render(cx), { marker: "panel" });
    assert.equal(rendered, cx);
    await app.close(cx);
    assert.equal(closed, cx);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});

test("main: missing role defaults to Panel and props overrides initial role", async () => {
  const cases = [
    { name: "default", props: {}, initial: undefined, expected: Panel },
    { name: "override", props: { role: "toggle" }, initial: { role: "panel" }, expected: Toggle },
  ];
  for (const c of cases) {
    const home = await tempHome("tf-entry-" + c.name + "-");
    const g = resetMock(home);
    g.props = c.props;
    try {
      const app = new TodoForest();
      const cx = makeCx();
      app.init(c.initial, cx);
      assert.ok(app.view instanceof c.expected, c.name);
      if (c.expected === Panel) await waitFor(() => !app.view.loading);
      await app.close(cx);
    } finally {
      await fs.rm(home, { recursive: true, force: true });
    }
  }
});

test("element mock: declaration guard loads and rejects undeclared methods", () => {
  assert.equal(declarationGuard.loaded, true);
  assert.ok(declarationGuard.count >= 3000, "guard names: " + declarationGuard.count);
  assert.ok(declarationGuard.source === "dts" || declarationGuard.source === "fixture");
  const el = createElement("div");
  assert.equal(typeof el.child, "function");
  assert.equal(el.bg(), el);
  assert.throws(() => el.definitely_not_a_kit_method(), /the kit does not declare \.definitely_not_a_kit_method\(\)/);
});
