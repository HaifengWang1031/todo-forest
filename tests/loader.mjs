const MOCKS = new URL("./mocks/", import.meta.url);

export function resolve(specifier, context, nextResolve) {
  if (specifier === "gpui-kit") {
    return { url: new URL("gpui-kit.mjs", MOCKS).href, shortCircuit: true };
  }
  if (specifier === "gpui-base") {
    return { url: new URL("gpui-base.mjs", MOCKS).href, shortCircuit: true };
  }
  if (specifier === "herdr") {
    let copy = null;
    try {
      copy = new URL(context.parentURL).searchParams.get("copy");
    } catch (e) {
      copy = null;
    }
    const url = new URL("herdr.mjs" + (copy ? "?copy=" + encodeURIComponent(copy) : ""), MOCKS);
    return { url: url.href, shortCircuit: true };
  }
  const resolved = nextResolve(specifier, context);
  // Every test loads the tab-bar toggle through one fixed ?copy=toggle URL:
  // Node then merges its coverage into a single module, and the toggle's
  // command queue stays distinct from the panel's. Canonicalising here keeps
  // main.js's plain "./toggle.js" import on that same module.
  if (resolved && typeof resolved.url === "string") {
    const plain = resolved.url.split("?")[0];
    if (plain.endsWith("/toggle.js") && resolved.url === plain) {
      return { ...resolved, url: plain + "?copy=toggle", shortCircuit: true };
    }
  }
  return resolved;
}
