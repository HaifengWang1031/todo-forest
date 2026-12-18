// Run work that awaits the host in a task context: a click handler's Context
// expires after the handler returns, but a task's AsyncContext stays valid.
// spawnTask also funnels synchronous spawn failures into one fallback so every
// action clears its busy flag, shows its message and repaints once.

export function spawnFrom(cx, app, body) {
  const source = cx && typeof cx.spawn === "function" ? cx : app.cx;
  if (!source || typeof source.spawn !== "function") return null;
  return source.spawn(body);
}

export function spawnTask(cx, app, body, onUnavailable) {
  let task = null;
  try {
    task = spawnFrom(cx, app, body);
  } catch (e) {
    task = null;
  }
  if (!task) {
    if (typeof onUnavailable === "function") onUnavailable();
    app.cx?.notify?.();
  }
  return task;
}
