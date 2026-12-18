// Colour and metric tokens for 专注花园, read from herdr's theme(). Every
// colour a view uses is named here, so light and dark appearances are followed
// automatically and no view holds a colour of its own.

export function buildTheme(t) {
  const tok = (name, fallback) => t[name] ?? t[fallback];
  return {
    // surfaces
    panelBg: tok("background", "surface"),
    cardBg: tok("surface"),
    cardBorder: tok("border"),
    subCardBg: tok("raised", "surface"),
    subCardBorder: tok("border"),
    inputBg: tok("background", "surface"),
    inputBorder: tok("input", "border"),
    // text
    text: tok("foreground"),
    muted: tok("muted"),
    dim: tok("dim", "muted"),
    // accents and states
    accent: tok("accent"),
    accentInk: tok("accent_foreground", "foreground"),
    solid: tok("solid", "foreground"),
    solidInk: tok("solid_foreground", "background"),
    danger: tok("blocked", "accent"),
    dangerInk: tok("accent_foreground", "foreground"),
    hover: tok("hover"),
    selected: tok("selected"),
    selectedBorder: tok("accent"),
    // illustrations
    ring: tok("idle", "dim"),
    plant: tok("muted"),
    clock: tok("foreground"),
    // metrics
    cardRadius: 14,
    rowRadius: 7,
  };
}
