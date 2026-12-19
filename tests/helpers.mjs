// Shared helpers for the mod's tests: a mock herdr host, a fake gpui context,
// and small tree utilities for the rendered element tree.
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { registerHooks } from "node:module";
import { resolve as resolveHook } from "./loader.mjs";

// Bare specifiers (gpui-kit, gpui-base, herdr) resolve to the mocks. One
// registration per process; test files that import this module need none.
if (!globalThis.__TF_HOOKS__) {
  registerHooks({ resolve: resolveHook });
  globalThis.__TF_HOOKS__ = true;
}

export const flush = async (rounds = 8) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setImmediate(r));
};

export const waitFor = async (cond, tries = 400) => {
  for (let i = 0; i < tries; i++) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("waitFor timed out");
};

export const tempHome = (prefix) => fs.mkdtemp(path.join(os.tmpdir(), prefix));

// "YYYY-MM-DD" for today, or for the day that many days away.
export const dayKey = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
};

export function resetMock(home, { panelShown = true, copies = {} } = {}) {
  const focusPanel = {
    id: "focus-panel",
    type: "block",
    hidden: !panelShown,
    content: { mod: "todo-forest", props: { role: "panel" } },
  };
  globalThis.__HERDR_MOCK__ = {
    home,
    shared: new Map(),
    copies: { toggle: { mod: "todo-forest", shown: true }, panel: { mod: "todo-forest", shown: panelShown }, ...copies },
    queues: {},
    notifications: [],
    sounds: [],
    closedOverlays: [],
    runs: [],
    execs: [],
    commands: [],
    layout: { type: "row", children: [focusPanel] },
    props: {},
    window: { active: true, visible: true },
    checking: false,
    failWrites: 0,
    colors: new Proxy({}, { get: (_t, k) => "color:" + String(k) }),
  };
  return globalThis.__HERDR_MOCK__;
}

export function makeCx() {
  const timers = [];
  const tasks = [];
  const cx = {
    notifies: 0,
    stopped: 0,
    timers,
    tasks,
    focusHandles: [],
    openedUrls: [],
    open_url(url) {
      cx.openedUrls.push(String(url));
    },
    focus_handle() {
      const handle = {
        focused: false,
        focus() {
          handle.focused = true;
          cx.focusedHandle = handle;
        },
        is_focused() {
          return handle.focused;
        },
        release() {
          handle.focused = false;
          return true;
        },
      };
      cx.focusHandles.push(handle);
      return handle;
    },
    notify() {
      cx.notifies++;
    },
    stop_propagation() {
      cx.stopped++;
    },
    spawn(fn) {
      // The real runtime's cx.spawn returns a Task handle, not a thenable.
      // Keep that shape here so awaiting it (a bug) fails in tests too.
      const state = { done: false };
      const p = Promise.resolve()
        .then(() => fn(cx))
        .finally(() => {
          state.done = true;
        });
      tasks.push(p);
      p.catch(() => {});
      return {
        cancel() {
          state.cancelled = true;
        },
        is_done() {
          return state.done;
        },
      };
    },
    timer: {
      every(ms, fn) {
        const t = { kind: "every", ms, fn, cancelled: false };
        timers.push(t);
        return {
          cancel() {
            t.cancelled = true;
          },
        };
      },
      after(ms, fn) {
        const t = { kind: "after", ms, fn, cancelled: false };
        timers.push(t);
        return {
          cancel() {
            t.cancelled = true;
          },
        };
      },
    },
  };
  return cx;
}

// Fire the one-shot timers that are waiting: this is how a deferred blur
// commit (scheduled with timer.after(0)) is settled in a test.
export function runAfterTimers(cx) {
  const due = cx.timers.filter((t) => t.kind === "after" && !t.cancelled);
  // In place: the context's timer keeps pushing into this same array.
  cx.timers.splice(0, cx.timers.length, ...cx.timers.filter((t) => t.kind !== "after"));
  for (const t of due) t.fn(cx);
}

// Load the panel module (shared across the file; each test builds its own
// Panel instance) against a temporary home. state, when given, is written to
// state.json first (an object, or a string for a damaged file).
export async function bootPanel(
  name,
  { state = null, panelShown = true, credentials = null, credentialsRaw = null, fetchImpl = null } = {},
) {
  const home = await tempHome("tf-" + name + "-");
  const g = resetMock(home, {
    panelShown,
    copies: {
      ["toggle-" + name]: { mod: "todo-forest", shown: true },
      ["panel-" + name]: { mod: "todo-forest", shown: panelShown },
    },
  });
  const file = path.join(home, "data/todo-forest/state.json");
  if (state !== null) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, typeof state === "string" ? state : JSON.stringify(state, null, 2), "utf8");
  }
  const credFile = path.join(home, "data/todo-forest/habitica.json");
  if (credentials !== null) {
    await fs.mkdir(path.dirname(credFile), { recursive: true });
    await fs.writeFile(credFile, JSON.stringify({ version: 1, ...credentials }, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
  } else if (credentialsRaw !== null) {
    await fs.mkdir(path.dirname(credFile), { recursive: true });
    await fs.writeFile(credFile, credentialsRaw, { encoding: "utf8", mode: 0o600 });
  }
  const prevFetch = globalThis.fetch;
  if (fetchImpl) globalThis.fetch = fetchImpl;
  const Panel = (await import("../src/app/panel.js")).default;
  const panel = new Panel();
  const cx = makeCx();
  panel.init(cx);
  await waitFor(() => !panel.loading);
  return {
    home,
    g,
    file,
    credFile,
    panel,
    cx,
    saved: async () => JSON.parse(await fs.readFile(file, "utf8")),
    cleanup: async () => {
      if (fetchImpl) globalThis.fetch = prevFetch;
      await fs.rm(home, { recursive: true, force: true });
    },
  };
}

// Press an element by id with the left button, as the runtime would.
export function click(root, id, cx) {
  const el = findById(root, id);
  if (!el) throw new Error("no element with id " + id);
  el.handlers.click[0]({ button: "left" }, cx);
  return el;
}

export function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  visit(node);
  for (const c of node._children || []) walk(c, visit);
}

export function findById(root, id) {
  let hit = null;
  walk(root, (n) => {
    if (!hit && n.nodeId === id) hit = n;
  });
  return hit;
}

export function textOf(root) {
  const out = [];
  walk(root, (n) => {
    for (const c of n._children || []) if (typeof c === "string") out.push(c);
  });
  return out.join("|");
}

export function imagePaths(root) {
  const out = [];
  walk(root, (n) => {
    if ((n.tag === "image" || n.tag === "svg") && typeof n.path === "string") out.push(n.path);
  });
  return out;
}

export function callVal(node, name) {
  let v;
  for (const [n, args] of node.calls || []) if (n === name) v = args[0];
  return v;
}

// Every string handed to any builder call or child of the tree, so a test can
// assert that no colour or word bypassed the theme and the string table.
export function allStrings(root) {
  const out = [];
  walk(root, (n) => {
    for (const c of n._children || []) if (typeof c === "string") out.push(c);
    for (const [, args] of n.calls || []) {
      for (const a of args) if (typeof a === "string") out.push(a);
    }
  });
  return out;
}

// Every element with an id, in render order, with its text and tooltip: the
// shape the snapshot tests compare.
export function snapshotTree(root) {
  const out = [];
  walk(root, (n) => {
    if (!n.nodeId) return;
    const text = (n._children || []).filter((c) => typeof c === "string").join(" ");
    const row = { id: n.nodeId, tag: n.tag };
    if (text) row.text = text;
    if (n.tooltipText) row.tooltip = n.tooltipText;
    if (typeof n.path === "string") row.path = n.path;
    out.push(row);
  });
  return out;
}

// GPUI delivers coordinates in the same pixel space for position, bounds and
// local_position. bounds is the dial's box, local_position is relative to it.
export function pointerEvent(bounds, angleDeg, radius, extra = {}) {
  const rad = (angleDeg * Math.PI) / 180;
  const lx = bounds.width / 2 + radius * Math.sin(rad);
  const ly = bounds.height / 2 - radius * Math.cos(rad);
  return {
    button: "left",
    click_count: 1,
    position: { x: bounds.x + lx, y: bounds.y + ly },
    local_position: { x: lx, y: ly },
    bounds: { ...bounds },
    modifiers: {},
    ...extra,
  };
}
