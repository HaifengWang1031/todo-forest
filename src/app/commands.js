// The host command channel shared by the panel and the tab-bar toggle: both
// pass their own nextCommand() and dispatch by the name with the mod prefix
// stripped, so the prefix rule lives in one place and each copy keeps its own
// command queue. A rejected nextCommand() means the host closed the channel,
// a refusing cx.spawn is contained and reported as null, and a throwing or
// rejecting handler is isolated so later commands still arrive.

export const COMMAND_PREFIX = "todo-forest.";

export function commandName(raw) {
  const text = String(raw ?? "");
  return text.startsWith(COMMAND_PREFIX) ? text.slice(COMMAND_PREFIX.length) : text;
}

export function runCommands(cx, nextCommand, handlers) {
  if (!cx || typeof cx.spawn !== "function" || typeof nextCommand !== "function") return null;
  let task = null;
  try {
    task = cx.spawn(async (c) => {
      for (;;) {
        let raw;
        try {
          raw = await nextCommand();
        } catch (e) {
          return;
        }
        const name = commandName(raw);
        const handler = handlers && typeof handlers === "object" ? handlers[name] : null;
        if (typeof handler !== "function") continue;
        try {
          await handler(c);
        } catch (e) {
          // One failing command (sync or async) must not stop later commands.
        }
      }
    });
  } catch (e) {
    task = null;
  }
  if (!task) {
    try {
      cx.notify?.();
    } catch (e) {
      // The view is already gone; there is nothing left to repaint.
    }
    return null;
  }
  return task;
}
