// Habitica credentials: validation, private storage (0600, its own file),
// loading, overwriting, clearing and failure handling.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs/promises";
import * as path from "path";
import { registerHooks } from "node:module";
import { resolve as resolveHook } from "./loader.mjs";
import { resetMock, tempHome } from "./helpers.mjs";

registerHooks({ resolve: resolveHook });
const {
  CREDENTIALS_VERSION,
  credentialsDir,
  credentialsPath,
  cleanCredentialPart,
  validateCredentials,
  maskUserId,
  loadCredentials,
  saveCredentials,
  clearCredentials,
  createCredentialsStore,
} = await import("../src/habitica/habitica-credentials.js");

const USER = "b0413351-405f-416f-8787-947ec1c85199";
const TOKEN = "0f8a1c2d-3e4b-4a5c-8d6e-7f8091a2b3c4";

async function withHome(run) {
  const home = await tempHome("tf-habitica-creds-");
  resetMock(home);
  try {
    return await run(home);
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
}

test("credential parts are trimmed, bounded and safe for a header", () => {
  assert.equal(cleanCredentialPart("  abc-123_XYZ  "), "abc-123_XYZ");
  assert.equal(cleanCredentialPart("abc 123"), "");
  assert.equal(cleanCredentialPart("abc\nx-api-key: y"), "");
  assert.equal(cleanCredentialPart("x".repeat(129)), "");
  assert.equal(cleanCredentialPart(42), "");
  assert.equal(cleanCredentialPart(null), "");
  assert.deepEqual(validateCredentials({ userId: " " + USER + " ", apiToken: TOKEN }), {
    ok: true,
    value: { userId: USER, apiToken: TOKEN },
  });
  assert.deepEqual(validateCredentials({ userId: "", apiToken: TOKEN }), { ok: false, error: "userId" });
  assert.deepEqual(validateCredentials({ userId: USER }), { ok: false, error: "apiToken" });
  assert.deepEqual(validateCredentials(null), { ok: false, error: "userId" });
  assert.equal(maskUserId(USER), "b041…5199");
  assert.equal(maskUserId("short"), "sh…");
  assert.equal(maskUserId(""), "");
});

test("save writes a 0600 file of its own and load reads it back", async () => {
  await withHome(async (home) => {
    assert.equal(credentialsDir(), path.join(home, "data/todo-forest"));
    assert.equal(credentialsPath(), path.join(home, "data/todo-forest/habitica.json"));
    assert.deepEqual(await loadCredentials(), { ok: false, error: "missing" });

    const saved = await saveCredentials({ userId: " " + USER, apiToken: TOKEN + " " });
    assert.deepEqual(saved, { ok: true, value: { userId: USER, apiToken: TOKEN } });
    const stat = await fs.stat(credentialsPath());
    assert.equal(stat.mode & 0o777, 0o600);
    const raw = await fs.readFile(credentialsPath(), "utf8");
    assert.deepEqual(JSON.parse(raw), { version: CREDENTIALS_VERSION, userId: USER, apiToken: TOKEN });
    assert.deepEqual(await loadCredentials(), { ok: true, value: { userId: USER, apiToken: TOKEN } });
    assert.deepEqual(
      (await fs.readdir(credentialsDir())).sort(),
      ["habitica.json"],
      "credentials must not be mixed into the state file",
    );
    await assert.rejects(fs.access(credentialsPath() + ".tmp"));
  });
});

test("saving tightens the data directory to 0700", async () => {
  await withHome(async () => {
    await fs.mkdir(credentialsDir(), { recursive: true });
    await fs.chmod(credentialsDir(), 0o755);
    assert.equal((await fs.stat(credentialsDir())).mode & 0o777, 0o755);
    const saved = await saveCredentials({ userId: USER, apiToken: TOKEN });
    assert.equal(saved.ok, true);
    assert.equal((await fs.stat(credentialsDir())).mode & 0o777, 0o700);
    assert.equal((await fs.stat(credentialsPath())).mode & 0o777, 0o600);
  });
});

test("overwriting tightens permissions and invalid input keeps the old file", async () => {
  await withHome(async () => {
    await saveCredentials({ userId: USER, apiToken: TOKEN });
    await fs.chmod(credentialsPath(), 0o644);
    assert.equal((await fs.stat(credentialsPath())).mode & 0o777, 0o644);

    assert.deepEqual(await saveCredentials({ userId: USER, apiToken: "new-token_1" }), {
      ok: true,
      value: { userId: USER, apiToken: "new-token_1" },
    });
    assert.equal((await fs.stat(credentialsPath())).mode & 0o777, 0o600);

    const before = await fs.readFile(credentialsPath(), "utf8");
    assert.deepEqual(await saveCredentials({ userId: USER, apiToken: "" }), { ok: false, error: "apiToken" });
    assert.deepEqual(await saveCredentials({ userId: "bad id", apiToken: "tok" }), { ok: false, error: "userId" });
    assert.equal(await fs.readFile(credentialsPath(), "utf8"), before);
    assert.deepEqual(await loadCredentials(), { ok: true, value: { userId: USER, apiToken: "new-token_1" } });
  });
});

test("a damaged or incomplete file is reported as unreadable", async () => {
  await withHome(async () => {
    await fs.mkdir(credentialsDir(), { recursive: true });
    const bad = [
      "{",
      "[]",
      "null",
      "{}",
      JSON.stringify({ userId: USER }),
      JSON.stringify({ userId: USER, apiToken: "bad token" }),
    ];
    for (const raw of bad) {
      await fs.writeFile(credentialsPath(), raw, "utf8");
      assert.deepEqual(await loadCredentials(), { ok: false, error: "unreadable" }, raw);
    }
    await fs.writeFile(
      credentialsPath(),
      JSON.stringify({ version: 99, userId: USER, apiToken: TOKEN, extra: true }),
      "utf8",
    );
    assert.deepEqual(await loadCredentials(), { ok: true, value: { userId: USER, apiToken: TOKEN } });
  });
});

test("clear removes the file and any leftover temp file, and tolerates a missing file", async () => {
  await withHome(async () => {
    assert.deepEqual(await clearCredentials(), { ok: true });
    await saveCredentials({ userId: USER, apiToken: TOKEN });
    await fs.writeFile(credentialsPath() + ".tmp", "x", "utf8");
    await fs.writeFile(credentialsPath() + ".abc-1.tmp", "y", "utf8");
    assert.deepEqual(await clearCredentials(), { ok: true });
    await assert.rejects(fs.access(credentialsPath()));
    await assert.rejects(fs.access(credentialsPath() + ".tmp"));
    await assert.rejects(fs.access(credentialsPath() + ".abc-1.tmp"));
  });
});

test("a file system failure returns an error instead of throwing", async () => {
  await withHome(async (home) => {
    await fs.mkdir(path.join(home, "data"), { recursive: true });
    await fs.writeFile(path.join(home, "data", "todo-forest"), "not a directory", "utf8");
    assert.deepEqual(await saveCredentials({ userId: USER, apiToken: TOKEN }), { ok: false, error: "io" });
    assert.deepEqual(await loadCredentials(), { ok: false, error: "io" });
  });
});

test("concurrent saves use distinct temp files and leave no leftovers", async () => {
  await withHome(async () => {
    const [a, b] = await Promise.all([
      saveCredentials({ userId: USER, apiToken: TOKEN }),
      saveCredentials({ userId: USER, apiToken: "new-token_2" }),
    ]);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.equal((await fs.stat(credentialsPath())).mode & 0o777, 0o600);
    assert.deepEqual(await fs.readdir(credentialsDir()), ["habitica.json"]);
    const loaded = await loadCredentials();
    assert.equal(loaded.ok, true);
    assert.ok([TOKEN, "new-token_2"].includes(loaded.value.apiToken));
  });
});

// The real Herdr runtime exposes only a subset of fs/promises: readFile,
// writeFile(path, contents), readdir, exists, unlink and mkdir. chmod and mv
// are run through herdr.exec. These helpers stand in for that subset so the
// fallback path is exercised, not only Node's fuller fs.
function runtimeFs() {
  const convert = (e) => {
    if (e && e.code === "ENOENT") return new Error("No such file or directory");
    if (e && e.code === "ENOTDIR") return new Error("Not a directory");
    return e;
  };
  return {
    async readFile(p, encoding) {
      assert.equal(arguments.length, 2, "runtime readFile takes (path, encoding)");
      assert.equal(encoding, "utf8");
      try {
        return await fs.readFile(p, encoding);
      } catch (e) {
        throw convert(e);
      }
    },
    async writeFile(p, contents) {
      assert.equal(arguments.length, 2, "runtime writeFile takes (path, contents)");
      assert.equal(typeof contents, "string");
      return fs.writeFile(p, contents, "utf8");
    },
    async readdir(p) {
      return fs.readdir(p);
    },
    async exists(p) {
      try {
        await fs.access(p);
        return true;
      } catch (e) {
        return false;
      }
    },
    async unlink(p) {
      try {
        return await fs.unlink(p);
      } catch (e) {
        throw convert(e);
      }
    },
    async mkdir(p, options) {
      assert.deepEqual(options, { recursive: true });
      return fs.mkdir(p, { recursive: true });
    },
  };
}

function hostCommands(calls) {
  return async (command, args) => {
    calls.push([command, ...args]);
    try {
      if (command === "chmod") await fs.chmod(args[1], parseInt(args[0], 8));
      else if (command === "mv") await fs.rename(args[1], args[2]);
      else throw new Error("unexpected command");
      return { code: 0, stdout: "", stderr: "" };
    } catch (e) {
      return { code: 1, stdout: "", stderr: String(e?.message ?? e) };
    }
  };
}

test("the runtime fs subset saves, loads and clears through chmod and mv", async () => {
  await withHome(async (home) => {
    const dir = credentialsDir();
    const file = credentialsPath();
    const calls = [];
    const store = createCredentialsStore({ fsImpl: runtimeFs(), execImpl: hostCommands(calls) });

    assert.deepEqual(await store.load(), { ok: false, error: "missing" });
    assert.deepEqual(await store.save({ userId: USER, apiToken: TOKEN }), {
      ok: true,
      value: { userId: USER, apiToken: TOKEN },
    });
    assert.equal((await fs.stat(dir)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await fs.readFile(file, "utf8")), {
      version: CREDENTIALS_VERSION,
      userId: USER,
      apiToken: TOKEN,
    });
    assert.deepEqual(await store.load(), { ok: true, value: { userId: USER, apiToken: TOKEN } });
    assert.deepEqual(
      calls.map((c) => c[0]),
      ["chmod", "chmod", "mv", "chmod"],
    );
    assert.deepEqual(calls[0].slice(1), ["700", dir]);
    assert.equal(calls[1][1], "600");
    assert.match(calls[1][2], /habitica\.json\.[a-z0-9-]+\.tmp$/);
    assert.deepEqual(calls[2].slice(1), ["-f", calls[1][2], file]);
    assert.deepEqual(calls[3].slice(1), ["600", file]);
    assert.deepEqual(await fs.readdir(dir), ["habitica.json"]);

    await fs.writeFile(file + ".left-1.tmp", "x", "utf8");
    calls.length = 0;
    assert.deepEqual(await store.clear(), { ok: true });
    assert.deepEqual(await fs.readdir(dir), []);
    assert.deepEqual(await store.clear(), { ok: true });
    assert.deepEqual(calls, []);
    assert.equal(file, path.join(home, "data/todo-forest/habitica.json"));
  });
});

test("the runtime fs subset reports a non-directory credentials path as io", async () => {
  await withHome(async (home) => {
    await fs.mkdir(path.join(home, "data"), { recursive: true });
    await fs.writeFile(path.join(home, "data", "todo-forest"), "not a directory", "utf8");
    const store = createCredentialsStore({ fsImpl: runtimeFs(), execImpl: hostCommands([]) });
    assert.deepEqual(await store.load(), { ok: false, error: "io" });
    assert.deepEqual(await store.save({ userId: USER, apiToken: TOKEN }), { ok: false, error: "io" });
  });
});

test("a failing host command is reported as io and leaves no temp file", async () => {
  await withHome(async () => {
    const failingMove = createCredentialsStore({
      fsImpl: runtimeFs(),
      execImpl: async (command) => ({ code: command === "mv" ? 1 : 0, stdout: "", stderr: "denied" }),
    });
    assert.deepEqual(await failingMove.save({ userId: USER, apiToken: TOKEN }), { ok: false, error: "io" });
    await assert.rejects(fs.access(credentialsPath()));
    assert.deepEqual(await fs.readdir(credentialsDir()), []);

    const refusingExec = createCredentialsStore({
      fsImpl: runtimeFs(),
      execImpl: async () => {
        throw new Error("cannot start");
      },
    });
    assert.deepEqual(await refusingExec.save({ userId: USER, apiToken: TOKEN }), { ok: false, error: "io" });
    await assert.rejects(fs.access(credentialsPath()));
    assert.deepEqual(await fs.readdir(credentialsDir()), []);

    // The temp file already had 0600 before the atomic replace, so a failed
    // final defensive chmod still leaves a private saved file and reports ok.
    let chmods = 0;
    const lateChmod = createCredentialsStore({
      fsImpl: runtimeFs(),
      execImpl: async (command, args) => {
        if (command === "chmod") {
          chmods += 1;
          if (chmods === 3) return { code: 1, stdout: "", stderr: "denied" };
          await fs.chmod(args[1], parseInt(args[0], 8));
        } else if (command === "mv") {
          await fs.rename(args[1], args[2]);
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    });
    assert.deepEqual(await lateChmod.save({ userId: USER, apiToken: TOKEN }), {
      ok: true,
      value: { userId: USER, apiToken: TOKEN },
    });
    assert.equal((await fs.stat(credentialsPath())).mode & 0o777, 0o600);
  });
});

test("load falls back to exists when a runtime error has no code or matching words", async () => {
  await withHome(async () => {
    const base = runtimeFs();
    const hidden = createCredentialsStore({
      fsImpl: {
        ...base,
        async readFile() {
          throw new Error("could not read");
        },
        async exists() {
          return false;
        },
      },
      execImpl: hostCommands([]),
    });
    assert.deepEqual(await hidden.load(), { ok: false, error: "missing" });

    const visible = createCredentialsStore({
      fsImpl: {
        ...base,
        async readFile() {
          throw new Error("could not read");
        },
        async exists() {
          return true;
        },
      },
      execImpl: hostCommands([]),
    });
    assert.deepEqual(await visible.load(), { ok: false, error: "io" });
  });
});

test("clear consults exists when unlink fails with an unrecognized runtime error", async () => {
  await withHome(async () => {
    const base = runtimeFs();
    const gone = createCredentialsStore({
      fsImpl: {
        ...base,
        async unlink() {
          throw new Error("remove refused");
        },
        async exists() {
          return false;
        },
      },
      execImpl: hostCommands([]),
    });
    assert.deepEqual(await gone.clear(), { ok: true });

    const stillThere = createCredentialsStore({
      fsImpl: {
        ...base,
        async unlink() {
          throw new Error("remove refused");
        },
        async exists() {
          return true;
        },
      },
      execImpl: hostCommands([]),
    });
    assert.deepEqual(await stillThere.clear(), { ok: false, error: "io" });
  });
});
