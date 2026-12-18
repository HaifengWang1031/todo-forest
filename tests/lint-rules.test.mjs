// Self-tests for the pure lint rules: the import cycle detector, the relative
// import scanner and the "views never assign to app state" rule.
import test from "node:test";
import assert from "node:assert/strict";
import { IMPORT_RE, findImportCycles, viewStateWrites } from "../scripts/lint-rules.mjs";

test("findImportCycles finds real cycles and leaves acyclic graphs alone", () => {
  const acyclic = new Map([
    ["a", ["b", "c"]],
    ["b", ["d"]],
    ["c", ["d"]],
    ["d", []],
  ]);
  assert.deepEqual(findImportCycles(acyclic), []);
  const three = new Map([
    ["a", ["b"]],
    ["b", ["c"]],
    ["c", ["a"]],
  ]);
  assert.deepEqual(findImportCycles(three), [["a", "b", "c", "a"]]);
  const self = new Map([["x", ["x"]]]);
  assert.deepEqual(findImportCycles(self), [["x", "x"]]);
  const two = new Map([
    ["a", ["b"]],
    ["b", ["a"]],
    ["c", ["d"]],
    ["d", ["c"]],
  ]);
  assert.deepEqual(findImportCycles(two), [["a", "b", "a"], ["c", "d", "c"]]);
  const lobe = new Map([
    ["entry", ["a"]],
    ["a", ["b"]],
    ["b", ["a"]],
  ]);
  assert.deepEqual(findImportCycles(lobe), [["a", "b", "a"]], "a cycle reached through a shared entry is trimmed");
});

test("the relative import scanner accepts single quotes, double quotes and dynamic import", () => {
  const src = 'import { a } from "./a.js"; export { b } from \'../b.js\'; import("./c.js"); import "pkg";';
  const found = Array.from(src.matchAll(IMPORT_RE), (m) => m[1]);
  assert.deepEqual(found, ["./a.js", "../b.js", "./c.js"]);
});

test("the view state rule catches app mutations but not reads or local declarations", () => {
  const code = "const { app } = v; const app = v.app; app.save(); const x = app.ui.mode;";
  assert.deepEqual(viewStateWrites(code), []);
  assert.deepEqual(viewStateWrites("app.notice = null;"), ["app.notice ="]);
  assert.deepEqual(viewStateWrites("app.ui.settings.showSettings = !open;"), ["app.ui.settings.showSettings ="]);
  assert.deepEqual(viewStateWrites("app.sync.count += 1;"), ["app.sync.count +="]);
  assert.deepEqual(viewStateWrites("if (app.ui.x === 1) {}"), []);
  assert.deepEqual(viewStateWrites("app.ui.expanded[key] = true;"), ["app.ui.expanded[key] ="]);
  assert.deepEqual(viewStateWrites("delete app.notice;"), ["delete app.notice"]);
  assert.deepEqual(viewStateWrites("delete app.ui.expanded[key];"), ["delete app.ui.expanded[key]"]);
  assert.deepEqual(viewStateWrites("app.sync.count++;"), ["app.sync.count++"]);
  assert.deepEqual(viewStateWrites("app.sync.count --;"), ["app.sync.count --"]);
  assert.deepEqual(viewStateWrites("app.ui.x ??= 1;"), ["app.ui.x ??="]);
  assert.deepEqual(viewStateWrites("app.ui.x &&= 1;"), ["app.ui.x &&="]);
  assert.deepEqual(viewStateWrites("app.ui.x ||= 1;"), ["app.ui.x ||="]);
  assert.deepEqual(viewStateWrites("Object.assign(app.ui, { x: 1 });"), ["Object.assign(app.ui"]);
  assert.deepEqual(viewStateWrites("Object.assign(app, { notice: null });"), ["Object.assign(app"]);
  assert.deepEqual(viewStateWrites("Reflect.set(app.ui, \"x\", 1);"), ["Reflect.set(app.ui"]);
  assert.deepEqual(viewStateWrites("Reflect.set(app, \"notice\", null);"), ["Reflect.set(app"]);
  assert.deepEqual(viewStateWrites("Object.assign(application, {});"), []);
  assert.deepEqual(viewStateWrites("Reflect.set(application, \"x\", 1);"), []);
});

test("the view state rule follows local aliases and destructured app objects", () => {
  const write = "const ui = app.ui;\nui.showSettings = true;";
  assert.deepEqual(viewStateWrites(write), ["ui.showSettings ="]);
  assert.deepEqual(viewStateWrites("const { ui } = app;\nui.mode = 1;"), ["ui.mode ="]);
  assert.deepEqual(viewStateWrites("const { ui: panelUi } = app;\npanelUi.x += 1;"), ["panelUi.x +="]);
  assert.deepEqual(viewStateWrites("const ui = app.ui;\ndelete ui.doneCard;"), ["delete ui.doneCard"]);
  // Reads through an alias are not writes, and aliases of other objects are ignored.
  assert.deepEqual(viewStateWrites("let ui = app.ui;\nui.showSettings = true;"), ["ui.showSettings ="]);
  assert.deepEqual(viewStateWrites("var panelUi = app.ui;\nObject.assign(panelUi, { x: 1 });"), ["Object.assign(panelUi"]);
  assert.deepEqual(viewStateWrites("let ui = app.ui;\nui.x ??= 1;\nReflect.set(ui, \"y\", 2);"), ["ui.x ??=", "Reflect.set(ui"]);
  assert.deepEqual(viewStateWrites("const x = 1; ui = app.ui;\nui.y++;"), ["ui.y++"]);
  assert.deepEqual(viewStateWrites("const ui = app.ui;\nconst open = ui.showSettings;"), []);
  assert.deepEqual(viewStateWrites("const other = { ui: {} };\nother.ui.x = 1;"), []);
  assert.deepEqual(viewStateWrites("const appLike = application;\nappLike.ui = 1;"), []);
});
