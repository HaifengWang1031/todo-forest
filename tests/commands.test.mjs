// The shared command channel: prefix stripping, unknown commands, a throwing
// handler and a closed channel.
import test from "node:test";
import assert from "node:assert/strict";
import { COMMAND_PREFIX, commandName, runCommands } from "../src/app/commands.js";

test("commandName strips only the mod prefix", () => {
  assert.equal(COMMAND_PREFIX, "todo-forest.");
  assert.equal(commandName("todo-forest.complete-pending"), "complete-pending");
  assert.equal(commandName("other.command"), "other.command");
  assert.equal(commandName(null), "");
  assert.equal(commandName(42), "42");
});

test("runCommands dispatches commands, survives a throwing handler and stops on a closed channel", async () => {
  const seen = [];
  const queue = [
    "todo-forest.complete-pending",
    "todo-forest.unknown",
    "complete-pending",
    "todo-forest.explode",
    "todo-forest.after",
  ];
  let closed = false;
  let spawnBody = null;
  const cx = {
    spawn(fn) {
      spawnBody = fn;
      return {
        cancel() {},
        is_done() {
          return false;
        },
      };
    },
  };
  const task = runCommands(
    cx,
    async () => {
      if (queue.length) return queue.shift();
      closed = true;
      throw new Error("channel closed");
    },
    {
      "complete-pending": () => seen.push("complete"),
      explode: () => {
        seen.push("explode");
        throw new Error("boom");
      },
      after: () => seen.push("after"),
    },
  );
  assert.ok(task);
  assert.equal(typeof spawnBody, "function");
  await spawnBody(cx);
  assert.deepEqual(seen, ["complete", "complete", "explode", "after"]);
  assert.equal(closed, true);
  assert.equal(runCommands(null, () => {}, {}), null);
  assert.equal(runCommands(cx, null, {}), null);
});

test("runCommands contains a spawn failure and an async handler rejection", async () => {
  const seen = [];
  let notified = 0;
  const spawnFails = {
    spawn() {
      throw new Error("stale context");
    },
    notify() {
      notified += 1;
    },
  };
  assert.equal(runCommands(spawnFails, async () => "todo-forest.explode", { explode: () => {} }), null);
  assert.equal(notified, 1, "a refused spawn asks the view to repaint");
  assert.equal(
    runCommands(
      {
        spawn() {
          throw new Error("stale context");
        },
        notify() {
          throw new Error("view gone");
        },
      },
      async () => "todo-forest.explode",
      {},
    ),
    null,
    "a failing notify is contained too",
  );

  const queue = ["todo-forest.async-fail", "todo-forest.after"];
  let spawnBody = null;
  const cx = {
    spawn(fn) {
      spawnBody = fn;
      return {
        cancel() {},
        is_done() {
          return false;
        },
      };
    },
  };
  const task = runCommands(
    cx,
    async () => {
      if (queue.length) return queue.shift();
      throw new Error("channel closed");
    },
    {
      "async-fail": async () => {
        seen.push("fail");
        await Promise.resolve();
        throw new Error("async boom");
      },
      after: () => seen.push("after"),
    },
  );
  assert.ok(task);
  await spawnBody(cx);
  assert.deepEqual(seen, ["fail", "after"], "the loop survives a rejected handler");
});
