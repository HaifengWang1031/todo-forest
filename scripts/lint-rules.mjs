// Pure helpers shared by scripts/lint.mjs and its self-tests: relative
// import discovery, import cycle detection, and the rule that views never
// assign app state directly (including bracket paths, delete, ++/--, compound
// assignments, Object.assign / Reflect.set and local aliases of app or one of
// its sub-objects).

export const IMPORT_RE = /(?:\bfrom|\bimport)\s*\(?\s*["'](\.[^"']+)["']/g;

export function findImportCycles(edges) {
  const marks = new Map();
  const cycles = [];
  const visit = (file, trail) => {
    const mark = marks.get(file);
    if (mark === "done") return;
    if (mark === "open") {
      const start = trail.indexOf(file);
      cycles.push((start >= 0 ? trail.slice(start) : trail).concat(file));
      return;
    }
    marks.set(file, "open");
    for (const target of edges.get(file) ?? []) {
      if (edges.has(target)) visit(target, trail.concat(file));
    }
    marks.set(file, "done");
  };
  for (const file of edges.keys()) visit(file, []);
  return cycles;
}

const IDENT = "[A-Za-z_$][\\w$]*";
const IDENT_RE = new RegExp("^" + IDENT + "$");
const MEMBER = "(?:\\." + IDENT + "|\\[[^\\]]+\\])";
const APP_PATH = "app" + MEMBER + "+(?![\\w$])";
const APP_REF = "app" + MEMBER + "*(?![\\w$])";
const ASSIGN = "\\s*(?:(?:[+\\-*/%]?=|\\?\\?=|&&=|\\|\\|=)(?!=)|(?:\\+\\+|--))";
const MUTATE_CALL = "\\b(?:Object\\.assign|Reflect\\.set)\\s*\\(\\s*";

function aliasNames(code) {
  const names = new Set();
  const direct = new RegExp("\\b(?:const|let|var)\\s+(" + IDENT + ")\\s*=\\s*" + APP_REF, "g");
  for (const m of code.matchAll(direct)) names.add(m[1]);
  const bare = new RegExp("(?:^|[;{}\\n])\\s*(" + IDENT + ")\\s*=\\s*" + APP_REF, "g");
  for (const m of code.matchAll(bare)) names.add(m[1]);
  const destructured = new RegExp("\\b(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*" + APP_REF, "g");
  for (const m of code.matchAll(destructured)) {
    for (const part of m[1].split(",")) {
      const piece = part.trim().split("=")[0].trim();
      if (!piece) continue;
      const alias = (piece.includes(":") ? piece.split(":").pop() : piece).trim();
      if (IDENT_RE.test(alias)) names.add(alias);
    }
  }
  return names;
}

const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function viewStateWrites(code) {
  const text = String(code ?? "");
  const hits = [];
  for (const m of text.matchAll(new RegExp("\\b" + APP_PATH + ASSIGN, "g"))) hits.push(m[0].trim());
  for (const m of text.matchAll(new RegExp("\\bdelete\\s+" + APP_PATH, "g"))) hits.push(m[0].trim());
  for (const m of text.matchAll(new RegExp(MUTATE_CALL + APP_REF, "g"))) hits.push(m[0].trim());
  for (const name of aliasNames(text)) {
    const id = escapeRe(name);
    const path = "\\b" + id + MEMBER + "+(?![\\w$])";
    const ref = "\\b" + id + MEMBER + "*(?![\\w$])";
    for (const m of text.matchAll(new RegExp(path + ASSIGN, "g"))) hits.push(m[0].trim());
    for (const m of text.matchAll(new RegExp("\\bdelete\\s+" + path, "g"))) hits.push(m[0].trim());
    for (const m of text.matchAll(new RegExp(MUTATE_CALL + ref, "g"))) hits.push(m[0].trim());
  }
  return hits;
}
