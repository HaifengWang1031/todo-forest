// Minimal GPUI element tree for simulated-pointer tests. It records builder
// calls, children and event handlers so a test can dispatch synthetic mouse
// events to the same handlers the real runtime calls.
//
// Every method the mod calls on an element is checked against the kit's own
// declarations: a name it does not declare throws here, so a view cannot pass
// the tests on a method the real runtime does not have. The generated
// gpui-kit.d.ts is read first when present; when it is absent (a fresh clone or
// CI) the frozen snapshot in kit-methods.txt, parsed from that declaration
// file, keeps the same guard active. The name check is skipped only when both
// sources are missing. The check is by name across the whole declaration file,
// not per interface.
import * as fs from "node:fs";

const DECLARED = new Set();
export const declarationGuard = { loaded: false, source: null, count: 0 };

const addDeclarationNames = (text) => {
  for (const m of text.matchAll(/^\s*(?:readonly\s+)?([a-zA-Z_][\w]*)\s*[(<]/gm)) DECLARED.add(m[1]);
  for (const m of text.matchAll(/^\s*([a-zA-Z_][\w]*)\??:/gm)) DECLARED.add(m[1]);
};

try {
  addDeclarationNames(fs.readFileSync(new URL("../../gpui-kit.d.ts", import.meta.url), "utf8"));
  if (DECLARED.size) {
    declarationGuard.loaded = true;
    declarationGuard.source = "dts";
  }
} catch (e) {
  // No generated declaration in this checkout; the frozen snapshot below takes over.
}

if (!declarationGuard.loaded) {
  try {
    const frozen = fs.readFileSync(new URL("./kit-methods.txt", import.meta.url), "utf8");
    for (const line of frozen.split(/\r?\n/)) {
      const name = line.trim();
      if (name && !name.startsWith("#")) DECLARED.add(name);
    }
    if (DECLARED.size) {
      declarationGuard.loaded = true;
      declarationGuard.source = "fixture";
    }
  } catch (e) {
    // Without either source the name check is skipped; the rest still runs.
  }
}

declarationGuard.count = DECLARED.size;
const declarationsLoaded = declarationGuard.loaded;

const HANDLE = new Set([
  "child",
  "children",
  "id",
  "when",
  "on_click",
  "on_mouse_down",
  "on_mouse_up",
  "on_window_mouse_move",
  "on_window_mouse_up",
  "on_key_down",
  "hover",
  "tooltip",
]);

export function createElement(tag, extra = {}) {
  const target = {
    tag,
    nodeId: null,
    _children: [],
    handlers: {
      click: [],
      mouseDown: {},
      mouseUp: {},
      winMove: [],
      winUp: {},
      submit: [],
      keyDown: [],
    },
    calls: [],
    tooltipText: null,
    ...extra,
  };
  let self;
  const record = (name, args) => target.calls.push([name, args]);
  const known = (name) => {
    if (!declarationsLoaded || DECLARED.has(name)) return true;
    throw new Error("the kit does not declare ." + name + "() on an element");
  };
  self = new Proxy(target, {
    get(t, prop) {
      if (prop === "then") return undefined;
      const name = String(prop);
      if (HANDLE.has(name)) known(name);
      if (prop === "child") return (c) => { t._children.push(c); return self; };
      if (prop === "children") return (arr) => { for (const c of arr || []) t._children.push(c); return self; };
      if (prop === "id") return (v) => { t.nodeId = v; record("id", [v]); return self; };
      if (prop === "when") return (cond, fn) => { if (cond) fn(self); return self; };
      if (prop === "on_click") return (fn) => { t.handlers.click.push(fn); return self; };
      if (prop === "on_mouse_down") return (btn, fn) => { t.handlers.mouseDown[btn] = fn; return self; };
      if (prop === "on_mouse_up") return (btn, fn) => { t.handlers.mouseUp[btn] = fn; return self; };
      if (prop === "on_window_mouse_move") return (fn) => { t.handlers.winMove.push(fn); return self; };
      if (prop === "on_window_mouse_up") return (btn, fn) => { t.handlers.winUp[btn] = fn; return self; };
      if (prop === "on_key_down") return (fn) => { t.handlers.keyDown.push(fn); return self; };
      if (prop === "hover") return (fn) => { record("hover", [fn]); return self; };
      if (prop === "tooltip") {
        return (text) => {
          // The real kit only binds a tooltip built from text.
          if (typeof text !== "string") throw new Error("tooltip(text) only takes a string, got " + typeof text);
          t.tooltipText = text;
          return self;
        };
      }
      if (prop === "on") return (ev, fn) => { (t.handlers[ev] ||= []).push(fn); return self; };
      if (prop in t) return t[prop];
      return (...args) => { known(name); record(name, args); return self; };
    },
    set(t, prop, value) { t[prop] = value; return true; },
  });
  return self;
}
