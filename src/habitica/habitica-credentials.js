// Habitica credentials live in their own file, never in state.json, backups,
// undo snapshots or shared state. The runtime's fs/promises is a small subset:
// it has readFile/writeFile/readdir/exists/unlink/mkdir, but no chmod, rename
// or rm, so permissions and the atomic replace go through herdr.exec there.
// Node's fuller fs is used when chmod/rename exist (tests). The token is only
// ever read back for the API client; the panel shows a masked user id.

import { appHome, exec } from "herdr";
import * as fs from "fs/promises";
import { pathsFor } from "../core/paths.js";

export const credentialsDir = () => pathsFor(appHome()).credentialsDir;
export const credentialsPath = () => pathsFor(appHome()).credentialsPath;

export const CREDENTIALS_VERSION = 1;
// One credential part as it may appear in an HTTP header: letters, digits,
// dash and underscore only, trimmed first and bounded in length.
const PART_RE = /^[A-Za-z0-9_-]{1,128}$/;
const TEMP_FROM = "habitica.json.";
const TEMP_TO = ".tmp";

let tmpSeq = 0;

export function cleanCredentialPart(raw) {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  return PART_RE.test(text) ? text : "";
}

export function validateCredentials(input) {
  const userId = cleanCredentialPart(input?.userId);
  const apiToken = cleanCredentialPart(input?.apiToken);
  if (!userId) return { ok: false, error: "userId" };
  if (!apiToken) return { ok: false, error: "apiToken" };
  return { ok: true, value: { userId, apiToken } };
}

// Only the user id is ever shown, and only its first and last four characters.
export function maskUserId(userId) {
  const id = cleanCredentialPart(userId);
  if (!id) return "";
  if (id.length <= 8) return id.slice(0, 2) + "…";
  return id.slice(0, 4) + "…" + id.slice(-4);
}

const MISSING_RE = /ENOENT|no such file|does not exist|not found|not_found|notfound|noent|missing/i;
const NOT_DIR_RE = /ENOTDIR|not a directory/i;

const errorText = (e) => {
  const code = typeof e?.code === "string" ? e.code : "";
  const message = typeof e === "string" ? e : String(e?.message ?? "");
  return { code, message };
};

// Runtime errors may not carry Node's code field, so the message is checked as
// well; a path under a regular file is a real io error, not a missing file.
function isNotDirError(e) {
  const { code, message } = errorText(e);
  return NOT_DIR_RE.test(code) || NOT_DIR_RE.test(message);
}

function isMissingError(e) {
  if (isNotDirError(e)) return false;
  const { code, message } = errorText(e);
  return MISSING_RE.test(code) || MISSING_RE.test(message);
}

async function runExec(execImpl, command, args) {
  const res = await execImpl(command, args);
  if (!res || res.code !== 0) throw new Error("command failed");
}

async function setMode(impl, path, mode) {
  if (typeof impl.fs.chmod === "function") {
    await impl.fs.chmod(path, mode);
    return;
  }
  const octal = mode.toString(8).padStart(3, "0");
  await runExec(impl.exec, "chmod", [octal, path]);
}

async function replaceFile(impl, from, to) {
  if (typeof impl.fs.rename === "function") {
    await impl.fs.rename(from, to);
    return;
  }
  await runExec(impl.exec, "mv", ["-f", from, to]);
}

async function removeFile(impl, path) {
  try {
    await impl.fs.unlink(path);
  } catch (e) {
    if (isMissingError(e)) return;
    if (isNotDirError(e)) throw e;
    // A runtime error may only say "not found"; confirm through exists.
    if (typeof impl.fs.exists === "function") {
      try {
        if (!(await impl.fs.exists(path))) return;
      } catch (e2) {
        // Fall through: the failure is reported as an io error.
      }
    }
    throw e;
  }
}

export function createCredentialsStore({ fsImpl = fs, execImpl = exec, home = appHome } = {}) {
  const impl = { fs: fsImpl, exec: execImpl };
  const layout = () => pathsFor(home());
  const dir = () => layout().credentialsDir;
  const file = () => layout().credentialsPath;

  async function load() {
    let text;
    try {
      text = await impl.fs.readFile(file(), "utf8");
    } catch (e) {
      if (isMissingError(e)) return { ok: false, error: "missing" };
      if (isNotDirError(e)) return { ok: false, error: "io" };
      const { code } = errorText(e);
      if (!code && typeof impl.fs.exists === "function") {
        try {
          if (!(await impl.fs.exists(file()))) return { ok: false, error: "missing" };
        } catch (e2) {
          // Unable to tell; treat it as an io failure below.
        }
      }
      return { ok: false, error: "io" };
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return { ok: false, error: "unreadable" };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, error: "unreadable" };
    const check = validateCredentials(parsed);
    if (!check.ok) return { ok: false, error: "unreadable" };
    return { ok: true, value: check.value };
  }

  async function save(input) {
    const check = validateCredentials(input);
    if (!check.ok) return check;
    const target = file();
    const tmp = target + "." + Date.now().toString(36) + "-" + ++tmpSeq + TEMP_TO;
    const payload = JSON.stringify({ version: CREDENTIALS_VERSION, ...check.value }, null, 2) + "\n";
    try {
      await impl.fs.mkdir(dir(), { recursive: true });
      await setMode(impl, dir(), 0o700);
      await impl.fs.writeFile(tmp, payload);
      await setMode(impl, tmp, 0o600);
      await replaceFile(impl, tmp, target);
      try {
        await setMode(impl, target, 0o600);
      } catch (e) {
        // The temp file already carried 0600 before the atomic replace, so the
        // target is private even if this defensive tightening fails.
      }
      return { ok: true, value: check.value };
    } catch (e) {
      try {
        await removeFile(impl, tmp);
      } catch (e2) {
        // The temporary file, if any, is replaced on the next save.
      }
      return { ok: false, error: "io" };
    }
  }

  async function clear() {
    try {
      await removeFile(impl, file());
    } catch (e) {
      return { ok: false, error: "io" };
    }
    try {
      const names = await impl.fs.readdir(dir());
      for (const name of names) {
        if (name.startsWith(TEMP_FROM) && name.endsWith(TEMP_TO)) {
          try {
            await removeFile(impl, dir() + "/" + name);
          } catch (e) {
            // A leftover temp file is retried on the next clear.
          }
        }
      }
    } catch (e) {
      // No data directory left: there is nothing more to clean.
    }
    return { ok: true };
  }

  return { load, save, clear };
}

const defaultStore = createCredentialsStore();

export const loadCredentials = () => defaultStore.load();
export const saveCredentials = (input) => defaultStore.save(input);
export const clearCredentials = () => defaultStore.clear();
