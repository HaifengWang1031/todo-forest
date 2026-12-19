// The Habitica client: request shapes, headers, rate metadata, error mapping
// and keeping the API token out of results.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve as resolveHook } from "./loader.mjs";

registerHooks({ resolve: resolveHook });
const { HABITICA_API_BASE, REQUEST_TIMEOUT_MS, createHabiticaClient } = await import("../src/habitica/habitica-client.js");

const USER = "user-1";
const TOKEN = "secret-token-123";

function response({ status = 200, data = null, success = true, headers = {}, message } = {}) {
  const map = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return {
    status,
    ok: status >= 200 && status < 300,
    headers:
      headers === null
        ? undefined
        : { get: (name) => (map.has(String(name).toLowerCase()) ? map.get(String(name).toLowerCase()) : null) },
    async json() {
      const body = { success, data };
      if (message !== undefined) body.message = message;
      return body;
    },
  };
}

function clientWith(responses, opts = {}) {
  const calls = [];
  const queue = Array.isArray(responses) ? responses.slice() : [responses];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next(url, init);
    return next;
  };
  const client = createHabiticaClient({ userId: USER, apiToken: TOKEN, fetchImpl, ...opts });
  return { client, calls };
}

test("a request carries credentials only in headers and returns data plus rate", async () => {
  const { client, calls } = clientWith(
    response({
      status: 201,
      data: [{ _id: "a1", text: "A" }],
      headers: { "X-RateLimit-Limit": "30", "X-RateLimit-Remaining": "29", "X-RateLimit-Reset": "15" },
    }),
  );
  const r = await client.createTasks([{ type: "todo", text: "A" }]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, [{ _id: "a1", text: "A" }]);
  assert.deepEqual(r.rate, { limit: 30, remaining: 29, resetInMs: 15000 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, HABITICA_API_BASE + "/tasks/user");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(calls[0].init.headers, {
    Accept: "application/json",
    "x-api-user": USER,
    "x-api-key": TOKEN,
    "x-client": USER + "-todo-forest",
    "Content-Type": "application/json",
  });
  assert.deepEqual(JSON.parse(calls[0].init.body), [{ type: "todo", text: "A" }]);
  assert.equal(JSON.stringify(r).includes(TOKEN), false);
});

test("each task and checklist method uses its path, verb and payload", async () => {
  const { client, calls } = clientWith(() => response({ data: { id: "t1" } }));
  await client.createTasks({ type: "daily", text: "D" });
  await client.getTasks();
  await client.getTasks("dailys");
  await client.getUser();
  await client.getTask("t1");
  await client.updateTask("t/1", { text: "new" });
  await client.scoreTask("t1", "up");
  await client.scoreTask("t1", "down");
  await client.addChecklistItem("t1", { text: "sub", completed: true });
  await client.updateChecklistItem("t1", "i1", { text: "sub2", completed: false });
  await client.updateChecklistItem("t1", "i1", { completed: true });
  await client.deleteChecklistItem("t1", "i1");
  const paths = calls.map((c) => c.init.method + " " + c.url.slice(HABITICA_API_BASE.length));
  assert.deepEqual(paths, [
    "POST /tasks/user",
    "GET /tasks/user",
    "GET /tasks/user?type=dailys",
    "GET /user",
    "GET /tasks/t1",
    "PUT /tasks/t%2F1",
    "POST /tasks/t1/score/up",
    "POST /tasks/t1/score/down",
    "POST /tasks/t1/checklist",
    "PUT /tasks/t1/checklist/i1",
    "PUT /tasks/t1/checklist/i1",
    "DELETE /tasks/t1/checklist/i1",
  ]);
  assert.deepEqual(JSON.parse(calls[0].init.body), [{ type: "daily", text: "D" }]);
  assert.equal(calls[1].init.body, undefined);
  assert.equal("Content-Type" in calls[1].init.headers, false);
  assert.deepEqual(JSON.parse(calls[5].init.body), { text: "new" });
  assert.equal(calls[6].init.body, undefined);
  assert.deepEqual(JSON.parse(calls[8].init.body), { text: "sub", completed: true });
  assert.deepEqual(JSON.parse(calls[9].init.body), { text: "sub2", completed: false });
  assert.deepEqual(JSON.parse(calls[10].init.body), { completed: true });
  assert.equal(calls[11].init.body, undefined);
});

test("bulk-score and cron use the v4 base, verbs and payloads", async () => {
  const { client, calls } = clientWith(() => response({ data: { tasks: [] } }));
  const items = [{ id: "d1", direction: "up" }, { id: "d2", direction: "up" }];
  await client.bulkScore(items);
  await client.cron();
  await client.bulkScore({ id: "d3", direction: "up" });
  const v4 = HABITICA_API_BASE.replace(/\/v3$/, "/v4");
  assert.equal(calls[0].url, v4 + "/tasks/bulk-score");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), items);
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(calls[1].url, v4 + "/cron");
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.body, undefined);
  assert.equal("Content-Type" in calls[1].init.headers, false);
  assert.equal(calls[2].url, v4 + "/tasks/bulk-score");
  assert.deepEqual(JSON.parse(calls[2].init.body), [{ id: "d3", direction: "up" }]);
  assert.equal(calls.every((c) => c.init.headers["x-api-key"] === TOKEN), true);

  const custom = clientWith(() => response({ data: {} }), { baseUrl: "https://example.test/api/v3///" });
  await custom.client.cron();
  assert.equal(custom.calls[0].url, "https://example.test/api/v4/cron");
  const other = clientWith(() => response({ data: {} }), { baseUrl: "https://example.test/custom/" });
  await other.client.bulkScore([]);
  assert.equal(other.calls[0].url, "https://example.test/custom/tasks/bulk-score");
});

test("an invalid score direction is rejected without a request", async () => {
  const { client, calls } = clientWith(response({ data: {} }));
  const r = await client.scoreTask("t1", "sideways");
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, "validation");
  assert.equal(calls.length, 0);
});

test("missing credentials never reach the network", async () => {
  let called = 0;
  const fetchImpl = async () => {
    called += 1;
    return response({ data: [] });
  };
  for (const creds of [{ userId: "", apiToken: TOKEN }, { userId: USER, apiToken: "" }, {}]) {
    const client = createHabiticaClient({ ...creds, fetchImpl });
    const r = await client.getTasks("todos");
    assert.equal(r.ok, false);
    assert.equal(r.error.kind, "credentials");
    assert.equal(r.error.status, 0);
  }
  assert.equal(called, 0);
});

test("HTTP errors map to kinds with status and message", async () => {
  const cases = [
    { status: 401, message: "Invalid credentials", kind: "auth" },
    { status: 403, message: "Forbidden", kind: "auth" },
    { status: 404, message: "Task not found", kind: "not-found" },
    { status: 400, message: "Text required", kind: "validation" },
    { status: 500, message: "Oops", kind: "server" },
    { status: 418, message: "", kind: "http" },
  ];
  for (const c of cases) {
    const { client } = clientWith(response({ status: c.status, message: c.message, success: false }));
    const r = await client.getTasks("todos");
    assert.equal(r.ok, false, "status " + c.status);
    assert.equal(r.error.kind, c.kind);
    assert.equal(r.error.status, c.status);
    assert.equal(r.error.message, c.message || "HTTP " + c.status);
    assert.equal(r.error.retryAfterMs, null);
  }
});

test("rate limits carry a retry delay from Retry-After, reset header or a default", async () => {
  let r = await clientWith(
    response({
      status: 429,
      message: "Rate limited",
      success: false,
      headers: { "Retry-After": "7", "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "9" },
    }),
  ).client.getTasks("todos");
  assert.equal(r.error.kind, "rate-limit");
  assert.equal(r.error.status, 429);
  assert.equal(r.error.retryAfterMs, 7000);
  assert.deepEqual(r.error.rate, { limit: null, remaining: 0, resetInMs: 9000 });

  r = await clientWith(
    response({ status: 429, success: false, headers: { "X-RateLimit-Reset": "12" } }),
  ).client.getTasks("todos");
  assert.equal(r.error.retryAfterMs, 12000);

  r = await clientWith(response({ status: 429, success: false })).client.getTasks("todos");
  assert.equal(r.error.retryAfterMs, 60000);
  assert.equal(r.error.message, "HTTP 429");
});

test("the token and user id are scrubbed from API and network error messages", async () => {
  let r = await clientWith(
    response({ status: 401, message: "bad " + TOKEN + " for " + USER, success: false }),
  ).client.getTasks("todos");
  assert.equal(r.error.kind, "auth");
  assert.equal(r.error.message.includes(TOKEN), false);
  assert.equal(r.error.message.includes(USER), false);
  assert.match(r.error.message, /\[redacted\]/);
  assert.equal(JSON.stringify(r).includes(TOKEN), false);

  r = await clientWith(new Error("connect failed for " + TOKEN + " as " + USER)).client.getTasks("todos");
  assert.equal(r.error.kind, "network");
  assert.equal(r.error.status, 0);
  assert.equal(r.error.retryAfterMs, null);
  assert.equal(JSON.stringify(r).includes(TOKEN), false);
  assert.equal(r.error.message.includes(USER), false);
});

test("malformed responses are protocol or api errors, never crashes", async () => {
  const bad = (res) => createHabiticaClient({ userId: USER, apiToken: TOKEN, fetchImpl: async () => res });

  let r = await bad({
    status: 200,
    headers: {},
    async json() {
      throw new Error("boom");
    },
  }).getTasks();
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, "protocol");

  r = await bad({ status: 200, async json() { return { success: true }; } }).getTasks();
  assert.equal(r.error.kind, "protocol");

  r = await bad({ status: 200, async json() { return null; } }).getTasks();
  assert.equal(r.error.kind, "protocol");

  r = await bad({ status: 200, async json() { return { success: false, message: "nope " + TOKEN }; } }).getTasks();
  assert.equal(r.error.kind, "api");
  assert.equal(r.error.message.includes(TOKEN), false);

  r = await bad({ async json() { return { success: true, data: [] }; } }).getTasks();
  assert.equal(r.error.kind, "protocol");
  assert.equal(r.error.status, 0);

  r = await bad({ status: 200, async json() { return { success: true, data: [] }; } }).getTasks();
  assert.equal(r.ok, true);
  assert.deepEqual(r.rate, { limit: null, remaining: null, resetInMs: null });
});

test("the default fetch is used and a custom base URL loses its trailing slash", async () => {
  const original = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url, init) => {
      seen.push({ url, init });
      return response({ data: [] });
    };
    const client = createHabiticaClient({ userId: USER, apiToken: TOKEN });
    const r = await client.getTasks("todos");
    assert.equal(r.ok, true);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, HABITICA_API_BASE + "/tasks/user?type=todos");

    const custom = clientWith(response({ data: [] }), { baseUrl: "https://example.test/api/v3///" });
    await custom.client.getTasks();
    assert.equal(custom.calls[0].url, "https://example.test/api/v3/tasks/user");
  } finally {
    globalThis.fetch = original;
  }
});

test("a stalled request fails as a network timeout and cancels its timer", async () => {
  let scheduled = null;
  let cancelled = 0;
  const after = (ms, fn) => {
    scheduled = { ms, fn };
    return {
      cancel() {
        cancelled += 1;
      },
    };
  };
  const { client, calls } = clientWith(() => new Promise(() => {}), { after });
  const pending = client.getUser();
  assert.ok(scheduled);
  assert.equal(scheduled.ms, REQUEST_TIMEOUT_MS);
  scheduled.fn();
  const r = await pending;
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, "timeout");
  assert.equal(r.error.status, 0);
  assert.match(r.error.message, /timed out/);
  assert.equal(calls.length, 1);
  assert.equal(cancelled, 1);
});

test("a request that finishes cancels its timeout timer", async () => {
  let scheduled = null;
  let cancelled = 0;
  const after = (ms, fn) => {
    scheduled = { ms, fn };
    return {
      cancel() {
        cancelled += 1;
      },
    };
  };
  const { client } = clientWith(response({ data: { ok: true } }), { after });
  const r = await client.getUser();
  assert.equal(r.ok, true);
  assert.equal(scheduled.ms, REQUEST_TIMEOUT_MS);
  assert.equal(cancelled, 1);
  scheduled.fn();
  assert.equal(cancelled, 1, "a late timer callback is ignored");
});

test("a response whose body never resolves also times out", async () => {
  let scheduled = null;
  let cancelled = 0;
  const after = (ms, fn) => {
    scheduled = { ms, fn };
    return {
      cancel() {
        cancelled += 1;
      },
    };
  };
  const fetchImpl = async () => ({
    status: 200,
    headers: { get: () => null },
    json: () => new Promise(() => {}),
  });
  const { client, calls } = clientWith(fetchImpl, { after });
  const pending = client.getUser();
  await Promise.resolve();
  await Promise.resolve();
  assert.ok(scheduled);
  assert.equal(scheduled.ms, REQUEST_TIMEOUT_MS);
  scheduled.fn();
  const r = await pending;
  assert.equal(r.ok, false);
  assert.equal(r.error.kind, "timeout");
  assert.match(r.error.message, /timed out/);
  assert.equal(calls.length, 1);
  assert.equal(cancelled, 1);
});
