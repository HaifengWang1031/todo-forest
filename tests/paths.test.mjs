// The data directory layout has one source of truth for the state store and
// the credential file.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs/promises";
import * as path from "path";
import { resetMock, tempHome } from "./helpers.mjs";

const { pathsFor, dataDir, statePath, backupDir, credentialsDir, credentialsPath } = await import("../src/core/paths.js");
const { createCredentialsStore } = await import("../src/habitica/habitica-credentials.js");
const {
  createStore,
  normalizeState,
  dataDir: storeDataDir,
  statePath: storeStatePath,
  backupDir: storeBackupDir,
} = await import("../src/core/store.js");

test("pathsFor is the single layout for state, backups and credentials", () => {
  assert.deepEqual(pathsFor("/home/tester"), {
    dataDir: "/home/tester/data/todo-forest",
    statePath: "/home/tester/data/todo-forest/state.json",
    backupDir: "/home/tester/data/todo-forest/backups",
    credentialsDir: "/home/tester/data/todo-forest",
    credentialsPath: "/home/tester/data/todo-forest/habitica.json",
  });
});

test("the store and the credential store resolve the same directory for a home", async () => {
  const home = await tempHome("tf-paths-");
  resetMock(home);
  try {
    assert.equal(dataDir(), path.join(home, "data/todo-forest"));
    assert.equal(credentialsDir(), dataDir());
    assert.equal(statePath(), path.join(home, "data/todo-forest/state.json"));
    assert.equal(backupDir(), path.join(home, "data/todo-forest/backups"));
    assert.equal(credentialsPath(), path.join(home, "data/todo-forest/habitica.json"));
    assert.equal(storeDataDir(), dataDir());
    assert.equal(storeStatePath(), statePath());
    assert.equal(storeBackupDir(), backupDir());
    assert.equal(path.dirname(storeStatePath()), credentialsDir(), "state and credentials share one directory");
    const store = createCredentialsStore({ home: () => home });
    const saved = await store.save({ userId: "user_12345678", apiToken: "token_abc" });
    assert.equal(saved.ok, true);
    const raw = JSON.parse(await fs.readFile(credentialsPath(), "utf8"));
    assert.equal(raw.userId, "user_12345678");
    assert.equal((await fs.stat(credentialsDir())).mode & 0o777, 0o700);

    // A real store save lands in the same directory as the credential file.
    const stateStore = createStore();
    await stateStore.load();
    stateStore.set(normalizeState({ todos: [{ text: "路径测试" }] }, Date.now()));
    await stateStore.save();
    const written = path.join(home, "data/todo-forest/state.json");
    const savedState = JSON.parse(await fs.readFile(written, "utf8"));
    assert.equal(savedState.todos.length, 1);
    assert.equal(path.dirname(written), path.dirname(credentialsPath()));
    const entries = await fs.readdir(path.dirname(credentialsPath()));
    assert.ok(entries.includes("state.json"), "the store wrote state.json next to habitica.json");
    assert.ok(entries.includes("habitica.json"));

    // The layout for an injected home resolves through pathsFor as well.
    const other = await tempHome("tf-paths-other-");
    try {
      const custom = createCredentialsStore({ home: () => other });
      assert.equal((await custom.save({ userId: "user_12345678", apiToken: "token_abc" })).ok, true);
      await fs.access(pathsFor(other).credentialsPath);
    } finally {
      await fs.rm(other, { recursive: true, force: true });
    }
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
});
