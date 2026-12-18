// Dependency-free checks over the mod's sources, tests and scripts: the
// conventions the code is written to, and the few things the runtime cannot
// provide. Run it with `npm run lint`; it exits non-zero when something is
// off. Template literals are read as plain strings, so an expression inside
// ${...} is not inspected.
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { TIERS, SPECIES_IDS, plantArt, plantWitheredArt } from "../src/focus/plant.js";
import { IMPORT_RE, findImportCycles, viewStateWrites } from "./lint-rules.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];
const fail = (file, message) => problems.push(path.relative(root, file) + ": " + message);

const exists = async (p) => {
  try {
    await fs.access(p);
    return true;
  } catch (e) {
    return false;
  }
};

const entries = async (dir, ok) =>
  (await fs.readdir(dir, { withFileTypes: true }))
    .filter((e) => e.isFile() && ok(e.name))
    .map((e) => path.join(dir, e.name))
    .sort();

// Sources may live in nested folders under src/; tests and scripts have
// their own scanners and are not part of the mod's runtime graph.
const SKIP = new Set([".git", "node_modules", "tests", "scripts", "coverage", "art"]);
const walk = async (dir, ok) => {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) out.push(...(await walk(p, ok)));
    } else if (e.isFile() && ok(e.name)) out.push(p);
  }
  return out;
};
const sources = (await walk(root, (n) => n.endsWith(".js"))).sort();
const testModules = await entries(path.join(root, "tests"), (n) => n.endsWith(".mjs"));
const tests = testModules.filter((p) => p.endsWith(".test.mjs"));
const testHelpers = testModules.length - tests.length;
const scripts = await entries(path.join(root, "scripts"), (n) => n.endsWith(".mjs") || n.endsWith(".sh"));

const MAX_LINES = 600;
const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
const HEX = /#[0-9a-fA-F]{3,8}\b/;
const FUNC_COLOUR = /\b(rgb|hsl)a?\(/;
const BROWSER = /\b(document|localStorage|sessionStorage|navigator|setTimeout|setInterval|requestAnimationFrame|require)\b/;
const ALLOWED_THEME = new Set(["src/ui/ui.js", "src/app/panel.js", "src/app/panel-render.js", "src/app/toggle.js"]);
const ALLOWED_FS = new Set(["src/core/store.js", "src/habitica/habitica-credentials.js"]);
const STRING_FILES = new Set(["src/strings/strings.js", "src/strings/strings-zh.js", "src/strings/strings-en.js"]);

// Split a source into code, string and comment segments, so a rule can ask
// about one kind alone.
function scan(text) {
  const out = [];
  let buf = "";
  let kind = "code";
  let quote = "";
  const push = (k, s) => {
    if (s) out.push({ kind: k, text: s });
  };
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    const d = text[i + 1];
    if (kind === "code") {
      if (c === "/" && d === "/") {
        push("code", buf);
        buf = "";
        kind = "comment";
        i += 2;
      } else if (c === "/" && d === "*") {
        push("code", buf);
        buf = "";
        kind = "block";
        i += 2;
      } else if (c === '"' || c === "'" || c === "`") {
        push("code", buf);
        buf = "";
        kind = "string";
        quote = c;
        i += 1;
      } else {
        buf += c;
        i += 1;
      }
      continue;
    }
    if (kind === "comment") {
      if (c === "\n") {
        push("comment", buf);
        buf = "";
        kind = "code";
      } else buf += c;
      i += 1;
      continue;
    }
    if (kind === "block") {
      if (c === "*" && d === "/") {
        push("comment", buf);
        buf = "";
        kind = "code";
        i += 2;
      } else {
        buf += c;
        i += 1;
      }
      continue;
    }
    // inside a string
    if (c === "\\") {
      buf += c + (d ?? "");
      i += 2;
    } else if (c === quote) {
      push("string", buf);
      buf = "";
      kind = "code";
      i += 1;
    } else {
      buf += c;
      i += 1;
    }
  }
  push(kind, buf);
  return out;
}

function views(text) {
  const segments = scan(text);
  return {
    code: segments.filter((s) => s.kind === "code").map((s) => s.text).join("\n"),
    strings: segments.filter((s) => s.kind === "string").map((s) => s.text),
    noComments: segments
      .map((s) => (s.kind === "string" ? '"' + s.text + '"' : s.kind === "code" ? s.text : ""))
      .join(""),
  };
}

const text = new Map();
for (const file of [...sources, ...testModules, ...scripts]) text.set(file, await fs.readFile(file, "utf8"));

for (const [file, raw] of text) {
  const isSource = sources.includes(file);
  const name = path.basename(file);
  const rel = path.relative(root, file).split(path.sep).join("/");

  // Hygiene, for every file.
  if (raw.includes("\t")) fail(file, "a tab character");
  if (raw.includes("\r")) fail(file, "a CR line ending");
  raw.split("\n").forEach((line, i) => {
    if (/[ ]+$/.test(line)) fail(file, "trailing spaces on line " + (i + 1));
  });
  if (!raw.endsWith("\n") || raw.endsWith("\n\n")) fail(file, "the file must end with exactly one newline");

  const v = views(raw);
  if (/\bdebugger\b/.test(v.code)) fail(file, "a debugger statement");

  // The rest is about what runs inside herdr, so only the mod's own sources
  // are held to it: tests and scripts run in Node and may print.
  if (!isSource) continue;

  if (/console\.log\b/.test(v.code)) fail(file, "a console.log");
  const global = BROWSER.exec(v.code);
  if (global) fail(file, "a global the runtime does not provide: " + global[0]);

  const lines = raw.split("\n").length;
  if (lines > MAX_LINES) fail(file, lines + " lines, over the limit of " + MAX_LINES);
  if (!STRING_FILES.has(rel)) {
    const hit = v.strings.find((s) => CJK.test(s));
    if (hit) fail(file, "words outside the strings modules: " + hit.slice(0, 40));
  }
  if (name.endsWith("-view.js")) {
    for (const hit of viewStateWrites(v.code)) fail(file, "a view assigns app state directly: " + hit);
  }
  for (const chunk of [...v.strings, v.code]) {
    const hex = HEX.exec(chunk) ?? FUNC_COLOUR.exec(chunk);
    if (hex) {
      fail(file, "a colour literal: " + hex[0]);
      break;
    }
  }
  if (/from\s+"(node:)?fs/.test(v.noComments) && !ALLOWED_FS.has(rel)) fail(file, "the file system is used outside an allowed module");
  if (/import\s*\{[^}]*\btheme\b[^}]*\}\s*from\s*"herdr"/.test(v.noComments) && !ALLOWED_THEME.has(rel)) {
    fail(file, "theme() is read outside ui.js, panel.js, panel-render.js and toggle.js");
  }
}

// An import nobody uses is dead weight.
const IMPORT_NAMES = /import\s+(?:\{([^}]*)\}|\*\s+as\s+([A-Za-z_$][\w$]*))\s+from\s+"[^"]+";/g;
for (const file of sources) {
  const v = views(text.get(file));
  for (const m of v.noComments.matchAll(IMPORT_NAMES)) {
    const names = m[1]
      ? m[1].split(",").map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean)
      : [m[2]];
    const rest = v.noComments.replace(m[0], "");
    for (const name of names) {
      const used = new RegExp("\\b" + name.replace(/\$/g, "\\$") + "\\b");
      if (!used.test(rest)) fail(file, "an import nothing uses: " + name);
    }
  }
}

// Every relative import resolves, and every source is reachable from main.js.
const edges = new Map();
for (const file of sources) {
  const list = [];
  for (const m of views(text.get(file)).noComments.matchAll(IMPORT_RE)) {
    const target = path.resolve(path.dirname(file), m[1]);
    if (await exists(target)) list.push(target);
    else fail(file, "imports a file that does not exist: " + m[1]);
  }
  edges.set(file, list);
}
const seen = new Set();
const queue = [path.join(root, "main.js")];
while (queue.length) {
  const file = queue.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  for (const target of edges.get(file) ?? []) queue.push(target);
}
for (const file of sources) if (!seen.has(file)) fail(file, "nothing imports it: it is not reachable from main.js");

// The import graph must stay acyclic: cycles make ownership and load order
// hard to reason about, even when the runtime tolerates them. The graph
// algorithm lives in lint-rules.mjs so tests can feed it synthetic cycles.
for (const cycle of findImportCycles(edges)) {
  fail(cycle[0], "an import cycle: " + cycle.map((f) => path.basename(f)).join(" -> "));
}

// Artwork: every path the code names is on disk, and nothing on disk is unused.
const assets = [];
for (const folder of ["art", "icons"]) {
  for (const name of await fs.readdir(path.join(root, folder))) {
    if (name.endsWith(".svg")) assets.push(folder + "/" + name);
  }
}
for (const id of SPECIES_IDS) {
  if (id === "oak") continue;
  const dir = path.join(root, "art/plants", id);
  let names;
  try {
    names = await fs.readdir(dir);
  } catch (e) {
    fail(dir, "missing species artwork folder");
    continue;
  }
  for (const name of names) {
    if (name.endsWith(".svg")) assets.push("art/plants/" + id + "/" + name);
  }
}
const named = new Set();
for (const file of sources) {
  const v = views(text.get(file));
  for (const m of v.noComments.matchAll(/mods\/todo-forest\/([\w/.-]+\.svg)/g)) {
    named.add(m[1]);
    if (!assets.includes(m[1])) fail(file, "artwork that is not on disk: " + m[1]);
  }
}
const mentioned = new Set();
for (const file of sources) {
  for (const s of views(text.get(file)).strings) {
    for (const m of s.matchAll(/[\w-]+\.svg/g)) mentioned.add(m[0]);
  }
}
const dynamic = new Set();
for (const id of SPECIES_IDS) {
  for (const tier of Object.keys(TIERS)) {
    const rel = plantArt(tier, id).replace("mods/todo-forest/", "");
    dynamic.add(path.basename(rel));
    if (!assets.includes(rel)) fail(path.join(root, rel), "missing artwork for " + id + "/" + tier);
  }
  const withered = plantWitheredArt(id).replace("mods/todo-forest/", "");
  dynamic.add(path.basename(withered));
  if (!assets.includes(withered)) fail(path.join(root, withered), "missing withered artwork for " + id);
}
for (const asset of assets) {
  const base = path.basename(asset);
  if (!mentioned.has(base) && !dynamic.has(base)) fail(path.join(root, asset), "artwork nothing refers to");
}

// The manifest and the scripts.
const modPath = path.join(root, "mod.json");
const mod = JSON.parse(await fs.readFile(modPath, "utf8"));
if (!mod.title) fail(modPath, "no title");
if (!Array.isArray(mod.palette) || mod.palette.length === 0) fail(modPath, "no palette entries");
for (const entry of mod.palette ?? []) {
  if (!entry.command) fail(modPath, "a palette entry without a command");
}

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8"));
for (const [script, command] of Object.entries(pkg.scripts ?? {})) {
  for (const m of command.matchAll(/(?:node|bash)\s+([\w.][\w./-]*)/g)) {
    if (!(await exists(path.join(root, m[1])))) fail(pkgPath, "script " + script + " runs a missing file: " + m[1]);
  }
}
if (!(await exists(path.join(root, "tests")))) fail(pkgPath, "the tests directory is missing");

if (problems.length) {
  console.error(problems.length + " problem" + (problems.length === 1 ? "" : "s") + ":");
  for (const p of problems) console.error("  " + p);
  process.exit(1);
}
console.log("lint: " + sources.length + " sources, " + tests.length + " test files, " + testHelpers + " test helpers, " + scripts.length + " scripts, " + assets.length + " artwork files — nothing to report");
