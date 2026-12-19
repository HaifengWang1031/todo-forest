// An in-memory Habitica server for tests: the task and checklist surface the
// sync engine uses, a fake Fetch adapter over it for panel tests, and the
// failure shape the client methods return.
const clone = (v) => JSON.parse(JSON.stringify(v));

export function makeServer(opts = {}) {
  let seq = 0;
  let intercept = null;
  const tasks = new Map();
  const calls = [];
  const nextId = (prefix) => prefix + "_" + (++seq);
  const rate = () => ({ limit: 30, remaining: opts.remaining ?? 29, resetInMs: opts.resetInMs ?? 1000 });
  const ok = (data) => ({ ok: true, data: clone(data), rate: rate() });
  const failWith = (kind, status, message, extra = {}) => ({
    ok: false,
    error: {
      kind,
      status,
      message,
      retryAfterMs: extra.retryAfterMs ?? null,
      rate: extra.rate ?? { limit: 30, remaining: 0, resetInMs: 1000 },
    },
  });
  const view = (t) => clone({ ...t, id: t.id, _id: t.id });
  const listFor = (type) => {
    const out = [];
    for (const t of tasks.values()) {
      if (type === "todos" && t.type === "todo" && !t.completed) out.push(view(t));
      else if (type === "completedTodos" && t.type === "todo" && t.completed) out.push(view(t));
      else if (type === "dailys" && t.type === "daily") out.push(view(t));
    }
    return out;
  };
  const server = {
    tasks,
    calls,
    user: {
      preferences: { timezoneOffset: opts.tzOffset ?? 0, dayStart: opts.dayStart ?? 0 },
      needsCron: opts.needsCron === true,
    },
    setIntercept(fn) {
      intercept = fn;
    },
    add(partial) {
      const id = partial.id || nextId("task");
      const task = {
        id,
        _id: id,
        type: "todo",
        text: "",
        notes: "",
        completed: false,
        checklist: [],
        createdAt: "2026-12-01T00:00:00.000Z",
        ...partial,
      };
      tasks.set(id, task);
      return task;
    },
    clearCalls() {
      calls.length = 0;
    },
    callsOf(method) {
      return calls.filter((c) => c.method === method);
    },
    client: null,
  };
  const run = (method, args, exec) => {
    calls.push({ method, args: clone(args) });
    if (intercept) {
      const injected = intercept({ method, args, server });
      if (injected) return injected;
    }
    return exec();
  };
  const requireTask = (id) => {
    const task = tasks.get(id);
    return task ? { task } : { error: failWith("not-found", 404, "Task not found") };
  };
  server.client = {
    getUser() {
      return run("getUser", [], () => ok(server.user));
    },
    getTasks(type) {
      return run("getTasks", [type], () => ok(listFor(type)));
    },
    getTask(id) {
      return run("getTask", [id], () => {
        const hit = requireTask(id);
        return hit.error ?? ok(view(hit.task));
      });
    },
    createTasks(payloads) {
      return run("createTasks", [payloads], () => {
        const list = Array.isArray(payloads) ? payloads : [payloads];
        const created = list.map((p) => {
          const id = nextId("task");
          const task = {
            id,
            _id: id,
            type: p.type,
            text: p.text,
            notes: p.notes ?? "",
            completed: false,
            checklist: (p.checklist ?? []).map((c) => ({
              id: nextId("chk"),
              text: c.text,
              completed: c.completed === true,
            })),
            createdAt: "2026-12-18T00:00:00.000Z",
            updatedAt: "2026-12-18T00:00:00.000Z",
          };
          if (p.type === "todo") task.dateCompleted = null;
          if (p.type === "daily") {
            task.frequency = p.frequency;
            task.everyX = p.everyX;
            task.startDate = p.startDate;
            if (p.repeat) task.repeat = clone(p.repeat);
            if (p.daysOfMonth) task.daysOfMonth = clone(p.daysOfMonth);
            if (p.weeksOfMonth) task.weeksOfMonth = clone(p.weeksOfMonth);
          }
          tasks.set(id, task);
          return view(task);
        });
        return ok(created.length === 1 ? created[0] : created);
      });
    },
    updateTask(id, patch) {
      return run("updateTask", [id, patch], () => {
        const hit = requireTask(id);
        if (hit.error) return hit.error;
        const t = hit.task;
        if (typeof patch.text === "string") t.text = patch.text;
        if (typeof patch.notes === "string") t.notes = patch.notes;
        for (const key of ["frequency", "everyX", "startDate", "repeat", "daysOfMonth", "weeksOfMonth"]) {
          if (key in patch) t[key] = clone(patch[key]);
        }
        return ok(view(t));
      });
    },
    scoreTask(id, direction) {
      return run("scoreTask", [id, direction], () => {
        const hit = requireTask(id);
        if (hit.error) return hit.error;
        const t = hit.task;
        if (t.type === "todo" || t.type === "daily") {
          if (t.completed && direction === "up") return failWith("auth", 401, "sessionOutdated");
          if (!t.completed && direction === "down") return failWith("auth", 401, "sessionOutdated");
        }
        t.completed = direction === "up";
        if (t.type === "todo") t.dateCompleted = t.completed ? "2026-12-18T09:00:00.000Z" : null;
        return ok({ delta: 1, lvl: 1 });
      });
    },
    addChecklistItem(taskId, item) {
      return run("addChecklistItem", [taskId, item], () => {
        const hit = requireTask(taskId);
        if (hit.error) return hit.error;
        hit.task.checklist.push({ id: nextId("chk"), text: item.text, completed: item.completed === true });
        return ok(view(hit.task));
      });
    },
    updateChecklistItem(taskId, itemId, patch) {
      return run("updateChecklistItem", [taskId, itemId, patch], () => {
        const hit = requireTask(taskId);
        if (hit.error) return hit.error;
        const item = hit.task.checklist.find((c) => c.id === itemId);
        if (!item) return failWith("not-found", 404, "Checklist item not found");
        if (typeof patch.text === "string") item.text = patch.text;
        if (typeof patch.completed === "boolean") item.completed = patch.completed;
        return ok(view(hit.task));
      });
    },
    deleteChecklistItem(taskId, itemId) {
      return run("deleteChecklistItem", [taskId, itemId], () => {
        const hit = requireTask(taskId);
        if (hit.error) return hit.error;
        const i = hit.task.checklist.findIndex((c) => c.id === itemId);
        if (i < 0) return failWith("not-found", 404, "Checklist item not found");
        hit.task.checklist.splice(i, 1);
        return ok(view(hit.task));
      });
    },
    bulkScore(items) {
      return run("bulkScore", [items], () => {
        const list = Array.isArray(items) ? items : [items];
        const out = [];
        for (const item of list) {
          const hit = requireTask(item?.id);
          if (hit.error) return hit.error;
          const t = hit.task;
          if (t.type === "todo" || t.type === "daily") {
            if (t.completed && item.direction === "up") return failWith("auth", 401, "sessionOutdated");
            if (!t.completed && item.direction === "down") return failWith("auth", 401, "sessionOutdated");
          }
          t.completed = item.direction === "up";
          if (t.type === "todo") t.dateCompleted = t.completed ? "2026-12-18T09:00:00.000Z" : null;
          out.push(view(t));
        }
        return ok({ tasks: out });
      });
    },
    cron() {
      return run("cron", [], () => {
        for (const t of tasks.values()) {
          if (t.type === "daily") t.completed = false;
        }
        server.user.needsCron = false;
        return ok({});
      });
    },
  };
  return server;
}

// Turn the HTTP calls a Habitica client makes into calls on the in-memory
// server above, so panel tests run the real client, headers and URL building.
export function fetchFor(server, { base = "https://habitica.com/api/v3" } = {}) {
  const calls = [];
  const jsonResponse = (status, payload, rate = null) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        const values = {
          "x-ratelimit-limit": String(rate?.limit ?? 30),
          "x-ratelimit-remaining": String(rate?.remaining ?? 29),
          "x-ratelimit-reset": String(Math.max(1, Math.ceil((rate?.resetInMs ?? 1000) / 1000))),
        };
        return values[key] ?? null;
      },
    },
    async json() {
      return payload;
    },
    async text() {
      return JSON.stringify(payload);
    },
  });
  const fetchImpl = async (url, init = {}) => {
    const method = String(init.method ?? "GET").toUpperCase();
    const full = String(url);
    const baseV3 = String(base).replace(/\/+$/, "");
    const baseV4 = /\/v3$/.test(baseV3) ? baseV3.slice(0, -2) + "v4" : baseV3;
    const path = full.startsWith(baseV3)
      ? full.slice(baseV3.length)
      : full.startsWith(baseV4)
        ? full.slice(baseV4.length)
        : full;
    const qAt = path.indexOf("?");
    const pathname = qAt < 0 ? path : path.slice(0, qAt);
    const params = new URLSearchParams(qAt < 0 ? "" : path.slice(qAt + 1));
    const body = init.body === undefined ? undefined : JSON.parse(String(init.body));
    calls.push({ method, path: pathname, headers: init.headers || {}, body });
    const parts = pathname.split("/").filter(Boolean);
    let res;
    if (method === "GET" && pathname === "/user") res = await server.client.getUser();
    else if (method === "GET" && pathname === "/tasks/user") res = await server.client.getTasks(params.get("type") || undefined);
    else if (method === "POST" && pathname === "/tasks/user") res = await server.client.createTasks(body);
    else if (method === "POST" && pathname === "/tasks/bulk-score") res = await server.client.bulkScore(body);
    else if (method === "POST" && pathname === "/cron") res = await server.client.cron();
    else if (method === "GET" && parts.length === 2 && parts[0] === "tasks") res = await server.client.getTask(decodeURIComponent(parts[1]));
    else if (method === "PUT" && parts.length === 2 && parts[0] === "tasks") res = await server.client.updateTask(decodeURIComponent(parts[1]), body);
    else if (method === "POST" && parts.length === 4 && parts[2] === "score") res = await server.client.scoreTask(decodeURIComponent(parts[1]), parts[3]);
    else if (method === "POST" && parts.length === 3 && parts[2] === "checklist") res = await server.client.addChecklistItem(decodeURIComponent(parts[1]), body);
    else if (method === "PUT" && parts.length === 4 && parts[2] === "checklist") res = await server.client.updateChecklistItem(decodeURIComponent(parts[1]), decodeURIComponent(parts[3]), body);
    else if (method === "DELETE" && parts.length === 4 && parts[2] === "checklist") res = await server.client.deleteChecklistItem(decodeURIComponent(parts[1]), decodeURIComponent(parts[3]));
    else return jsonResponse(404, { success: false, message: "no route for " + method + " " + pathname });
    if (res && res.ok) return jsonResponse(200, { success: true, data: res.data }, res.rate);
    const err = (res && res.error) || {};
    return jsonResponse(err.status || 500, { success: false, message: err.message || "request failed" }, err.rate);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

// A failed result in the shape the client methods return, for intercepts.
export function habiticaFailure(kind, status, message, extra = {}) {
  return {
    ok: false,
    error: {
      kind,
      status,
      message,
      retryAfterMs: extra.retryAfterMs ?? null,
      rate: extra.rate ?? { limit: 30, remaining: 29, resetInMs: 1000 },
    },
  };
}
