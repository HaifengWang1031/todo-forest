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
  return nextResolve(specifier, context);
}
