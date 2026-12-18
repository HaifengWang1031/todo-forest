import * as fs from "fs/promises";
import * as nodePath from "path";

const COPY_ID = new URL(import.meta.url).searchParams.get("copy");

function G() {
  return (globalThis.__HERDR_MOCK__ ||= {
    home: "/tmp/herdr-mock",
    shared: new Map(),
    copies: {},
    queues: {},
    notifications: [],
    sounds: [],
    closedOverlays: [],
    runs: [],
    commands: [],
    layout: { type: "row", children: [] },
    props: {},
    window: { active: true, visible: true },
    checking: false,
    colors: new Proxy({}, { get: (_t, k) => "color:" + String(k) }),
  });
}

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children || []) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return null;
}

export function deliver(copyId, cmd) {
  const g = G();
  const q = (g.queues[copyId] ||= { items: [], waiters: [] });
  if (q.waiters.length) q.waiters.shift()(cmd);
  else q.items.push(cmd);
}

export async function exec(command, args = [], options = {}) {
  const g = G();
  (g.execs ||= []).push({ command, args, options });
  return { code: 0, stdout: "", stderr: "" };
}

export function appHome() { return G().home; }
export function checking() { return !!G().checking; }
export function theme() { return G().colors; }
export function window() { return G().window; }
export function layout() { return G().layout; }
export function props() { return G().props; }
export function notify(n) { G().notifications.push(n); }
export function playSound(s) { G().sounds.push(s); }
export function closeOverlay(id) { G().closedOverlays.push(id); }

export function shared(key) {
  const v = G().shared.get(key);
  return v === undefined ? null : v;
}
export function setShared(key, value) {
  const g = G();
  g.shared.set(key, value);
  g.sharedWrites = (g.sharedWrites || 0) + 1;
  return null;
}

export function nextCommand() {
  if (!COPY_ID) return new Promise(() => {});
  const g = G();
  const q = (g.queues[COPY_ID] ||= { items: [], waiters: [] });
  if (q.items.length) return Promise.resolve(q.items.shift());
  return new Promise((resolve) => q.waiters.push(resolve));
}

export function run(name, args = {}) {
  const g = G();
  g.runs.push({ name, args });
  if (name === "layout.toggle" || name === "layout.hide" || name === "layout.show") {
    g.commands.push({ name, args });
    const node = findNode(g.layout, args && args.id);
    if (node) node.hidden = name === "layout.toggle" ? !node.hidden : name === "layout.hide";
    return;
  }
  let matched = false;
  for (const [copyId, info] of Object.entries(g.copies || {})) {
    if (info.mod && name.startsWith(info.mod + ".")) {
      matched = true;
      if (!info.shown) continue;
      deliver(copyId, name.slice(info.mod.length + 1));
    }
  }
  if (!matched) g.commands.push({ name, args });
}

export async function readTextFile(file) {
  return await fs.readFile(file, "utf8");
}

export async function writeTextFile(file, text, expected) {
  const g = G();
  g.writes = (g.writes || 0) + 1;
  if (g.failWrites > 0) {
    g.failWrites -= 1;
    throw new Error("write failed (mock)");
  }
  let cur = null;
  try {
    cur = await fs.readFile(file, "utf8");
  } catch (e) {
    cur = null;
  }
  if (typeof expected === "string" && cur !== expected) throw new Error("stale write");
  await fs.mkdir(nodePath.dirname(file), { recursive: true });
  await fs.writeFile(file, text, "utf8");
}
