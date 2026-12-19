// A minimal Habitica API client for todos, dailies, checklists and the RYA
// settlement calls (v3 routes plus the v4 bulk-score override).
// One call is one HTTP request: it never throws, never retries and never
// sleeps (the panel's tick and the sync engine decide when to try again).
// Results are plain objects so callers can inspect and persist a blocked
// state:
//   { ok: true, data, rate }
//   { ok: false, error: { kind, status, message, retryAfterMs, rate } }
// The API token travels only in the request headers; error messages are
// scrubbed of it before they leave this module.

export const HABITICA_API_BASE = "https://habitica.com/api/v3";
export const REQUEST_TIMEOUT_MS = 30000;
const DEFAULT_RETRY_MS = 60000;

function defaultFetch(...args) {
  return globalThis.fetch(...args);
}

function readHeader(res, name) {
  const headers = res?.headers;
  if (!headers) return null;
  if (typeof headers.get === "function") {
    const value = headers.get(name);
    return value === undefined ? null : value;
  }
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? null : headers[key];
}

function intHeader(res, name) {
  const raw = readHeader(res, name);
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function rateOf(res) {
  const resetIn = intHeader(res, "x-ratelimit-reset");
  return {
    limit: intHeader(res, "x-ratelimit-limit"),
    remaining: intHeader(res, "x-ratelimit-remaining"),
    resetInMs: resetIn === null ? null : resetIn * 1000,
  };
}

function retryAfterOf(res, rate) {
  const seconds = intHeader(res, "retry-after");
  if (seconds !== null && seconds > 0) return seconds * 1000;
  if (rate.resetInMs !== null && rate.resetInMs > 0) return rate.resetInMs;
  return DEFAULT_RETRY_MS;
}

// Error text can echo request headers or routes; scrub every secret we hold.
function redact(text, secrets) {
  let out = String(text ?? "");
  const list = Array.isArray(secrets) ? secrets : [secrets];
  for (const secret of list) {
    if (typeof secret === "string" && secret) out = out.split(secret).join("[redacted]");
  }
  return out.replace(/\s+/g, " ").trim().slice(0, 200);
}

function kindForStatus(status) {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not-found";
  if (status === 429) return "rate-limit";
  if (status === 400 || status === 409 || status === 422) return "validation";
  if (status >= 500) return "server";
  return "http";
}

function failure(kind, status, message, secrets, rate, retryAfterMs = null) {
  return {
    ok: false,
    error: {
      kind,
      status,
      message: redact(message, secrets),
      retryAfterMs,
      rate: rate ?? rateOf(null),
    },
  };
}

// A request that never settles would keep the only sync pass alive forever
// and block disconnecting. The panel passes a scheduler built on the host
// timer (the runtime has no setTimeout); without one the promise is unchanged.
function withTimeout(promise, timeoutMs, after) {
  if (!(Number(timeoutMs) > 0) || typeof after !== "function") return promise;
  return new Promise((resolve, reject) => {
    let settled = false;
    let task = null;
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      if (task && typeof task.cancel === "function") {
        try {
          task.cancel();
        } catch (e) {
          // The timer already went away with its view.
        }
      }
      fn(value);
    };
    task = after(Number(timeoutMs), () => {
      const error = new Error("request timed out");
      error.code = "TIMEOUT";
      settle(reject, error);
    });
    Promise.resolve(promise).then((value) => settle(resolve, value), (error) => settle(reject, error));
  });
}

async function readJson(res) {
  try {
    if (typeof res?.json === "function") return await res.json();
  } catch (e) {
    return undefined;
  }
  return undefined;
}

export function createHabiticaClient({ userId, apiToken, fetchImpl, baseUrl = HABITICA_API_BASE, timeoutMs = REQUEST_TIMEOUT_MS, after = null } = {}) {
  const doFetch = typeof fetchImpl === "function" ? fetchImpl : defaultFetch;
  const base = String(baseUrl || HABITICA_API_BASE).replace(/\/+$/, "");
  // API v4 proxies v3 routes by default; only the bulk-score route lives in
  // the v4 controller, and the official client settles RYA through v4 too.
  const baseV4 = /\/v3$/.test(base) ? base.slice(0, -2) + "v4" : base;
  const user = typeof userId === "string" ? userId.trim() : "";
  const token = typeof apiToken === "string" ? apiToken.trim() : "";
  const secrets = [token, user];
  const ready = !!user && !!token;

  async function request(method, path, body, root = base) {
    if (!ready) return failure("credentials", 0, "missing credentials", secrets, rateOf(null));
    const headers = {
      Accept: "application/json",
      "x-api-user": user,
      "x-api-key": token,
      "x-client": user + "-todo-forest",
    };
    const init = { method, headers };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    let res;
    let payload;
    try {
      // The timeout covers the whole exchange, including reading the JSON
      // body: a response that arrives and then stalls must not pin the pass.
      const exchange = (async () => {
        const response = await doFetch(root + path, init);
        const data = await readJson(response);
        return { response, data };
      })();
      const out = await withTimeout(exchange, timeoutMs, after);
      res = out.response;
      payload = out.data;
    } catch (e) {
      const kind = e?.code === "TIMEOUT" ? "timeout" : "network";
      return failure(kind, 0, e?.message ?? "network error", secrets, rateOf(null));
    }
    const status = Number(res?.status);
    const rate = rateOf(res);
    if (!Number.isFinite(status) || status < 100) {
      return failure("protocol", 0, "malformed response", secrets, rate);
    }
    if (status < 200 || status >= 300) {
      const kind = kindForStatus(status);
      const fallback = "HTTP " + status;
      const message = payload && typeof payload.message === "string" && payload.message ? payload.message : fallback;
      const retryAfterMs = kind === "rate-limit" ? retryAfterOf(res, rate) : null;
      return failure(kind, status, message, secrets, rate, retryAfterMs);
    }
    if (!payload || typeof payload !== "object") {
      return failure("protocol", status, "invalid JSON response", secrets, rate);
    }
    if (payload.success === false) {
      const message = typeof payload.message === "string" && payload.message ? payload.message : "API error";
      return failure("api", status, message, secrets, rate);
    }
    if (!("data" in payload)) {
      return failure("protocol", status, "missing data in response", secrets, rate);
    }
    return { ok: true, data: payload.data, rate };
  }

  const enc = (part) => encodeURIComponent(String(part));

  return {
    getUser() {
      return request("GET", "/user");
    },
    getTasks(type) {
      const query = typeof type === "string" && type ? "?type=" + enc(type) : "";
      return request("GET", "/tasks/user" + query);
    },
    getTask(id) {
      return request("GET", "/tasks/" + enc(id));
    },
    createTasks(tasks) {
      const body = Array.isArray(tasks) ? tasks : [tasks];
      return request("POST", "/tasks/user", body);
    },
    updateTask(id, patch) {
      return request("PUT", "/tasks/" + enc(id), patch ?? {});
    },
    scoreTask(id, direction) {
      if (direction !== "up" && direction !== "down") {
        return Promise.resolve(failure("validation", 0, "invalid direction", secrets, rateOf(null)));
      }
      return request("POST", "/tasks/" + enc(id) + "/score/" + direction);
    },
    addChecklistItem(taskId, { text, completed = false } = {}) {
      return request("POST", "/tasks/" + enc(taskId) + "/checklist", { text, completed: completed === true });
    },
    updateChecklistItem(taskId, itemId, { text, completed } = {}) {
      const body = {};
      if (typeof text === "string") body.text = text;
      if (typeof completed === "boolean") body.completed = completed;
      return request("PUT", "/tasks/" + enc(taskId) + "/checklist/" + enc(itemId), body);
    },
    deleteChecklistItem(taskId, itemId) {
      return request("DELETE", "/tasks/" + enc(taskId) + "/checklist/" + enc(itemId));
    },
    bulkScore(items) {
      const body = Array.isArray(items) ? items : [items];
      return request("POST", "/tasks/bulk-score", body, baseV4);
    },
    cron() {
      return request("POST", "/cron", undefined, baseV4);
    },
  };
}
