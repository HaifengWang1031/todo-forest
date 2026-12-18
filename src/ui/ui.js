// Shared building blocks for the views: one card, one row, one button
// shape. Sizes are fixed here so every list in the panel lines up, and every
// colour comes from the theme tokens in theme.js.

import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { theme } from "herdr";

// Glyphs are language-neutral, so they live with the components rather than
// in strings.js.
export const GLYPH = {
  check: "✓",
  play: "▶",
  up: "↑",
  down: "↓",
  del: "×",
  minus: "−",
  plus: "+",
  expand: "▸",
  collapse: "▾",
  dot: "·",
};

// Every control is at least this big, so a row reads as one line of equal
// height wherever it appears.
export const SIZE = {
  row: 34,
  check: 18,
  icon: 28,
  smallIcon: 24,
  step: 28,
  day: 28,
  input: 34,
};

// A clickable element: pointer cursor, hover colours, a pressed state that
// dims (and optionally recolours) while the mouse is held down, and a press
// that does not fall through to the layout around it.
export function press(el, id, fn, opts = {}) {
  const t = theme();
  return el
    .id(id)
    .cursor_pointer()
    .hover((s) => s.bg(opts.hoverBg ?? t.hover).text_color(opts.hoverColor ?? t.foreground))
    .active((s) => {
      s.opacity(opts.activeOpacity ?? 0.7);
      if (opts.activeBg) s.bg(opts.activeBg);
      if (opts.activeColor) s.text_color(opts.activeColor);
    })
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      fn(cx);
    });
}

export function card(S, { pad = 11, gap = 8 } = {}) {
  return v_flex()
    .flex_none()
    .w_full()
    .gap(gap)
    .rounded(S.cardRadius)
    .bg(S.cardBg)
    .border_1()
    .border_color(S.cardBorder)
    .p(pad);
}

export function subCard(S, { pad = 9, gap = 8 } = {}) {
  return v_flex()
    .w_full()
    .gap(gap)
    .p(pad)
    .rounded(9)
    .bg(S.subCardBg)
    .border_1()
    .border_color(S.cardBorder);
}

// Dot, title, and an optional quiet figure on the right.
export function sectionHead(S, title, right) {
  return h_flex()
    .w_full()
    .items_center()
    .justify_between()
    .child(
      h_flex()
        .items_center()
        .gap(5)
        .child(div().size(5).rounded_full().bg(S.accent))
        .child(div().text_size(11.5).font_semibold().text_color(S.text).child(title)),
    )
    .when(right !== null && right !== undefined && right !== "", (el) =>
      el.child(div().text_size(10.5).text_color(S.dim).child(right)),
    );
}

export function line(S, text, { size = 11, color = S.dim } = {}) {
  return div().text_size(size).text_color(color).child(text);
}

// A tick box. A disabled one (a daily that is not due today) draws a dot and
// takes no press.
export function checkBox(S, { id, checked, disabled = false, label, onToggle }) {
  const box = h_flex()
    .size(SIZE.check)
    .flex_none()
    .items_center()
    .justify_center()
    .rounded(5)
    .border_1()
    .border_color(checked ? S.accent : S.inputBorder)
    .bg(checked ? S.accent : S.inputBg)
    .when(typeof label === "string", (el) => el.accessibility_label(label));
  if (disabled) return box.child(div().size(4).rounded_full().bg(S.dim));
  return press(box, id, onToggle, { hoverBg: checked ? S.accent : S.hover, hoverColor: checked ? S.accentInk : S.text }).when(
    checked,
    (el) => el.child(div().text_size(10.5).font_bold().text_color(S.accentInk).child(GLYPH.check)),
  );
}

export function iconButton(S, { id, glyph, tip, label, onClick, active = false, size = SIZE.icon }) {
  const name = typeof label === "string" ? label : typeof tip === "string" ? tip : String(glyph);
  return press(
    h_flex()
      .size(size)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .text_size(11.5)
      .text_color(active ? S.text : S.dim),
    id,
    onClick,
    { hoverBg: S.hover, hoverColor: S.text },
  )
    .when(typeof tip === "string", (el) => el.tooltip(tip))
    .accessibility_label(name)
    .child(glyph);
}

// A small bordered label that acts as a button: schedule badges, "Today".
// tone "accent" is the one call to action on a row.
export function chip(S, { id, text, tip, label, active = false, tone = "quiet", onClick }) {
  const accent = tone === "accent";
  return press(
    h_flex()
      .h(26)
      .px(7)
      .flex_none()
      .items_center()
      .gap(4)
      .rounded(6)
      .bg(accent ? S.accent : active ? S.selected : S.inputBg)
      .border_1()
      .border_color(accent ? S.accent : active ? S.selectedBorder : S.inputBorder),
    id,
    onClick,
    { hoverBg: accent ? S.accent : S.hover, hoverColor: accent ? S.accentInk : S.text },
  )
    .when(typeof tip === "string", (el) => el.tooltip(tip))
    .accessibility_label(typeof label === "string" ? label : text)
    .child(div().text_size(10.5).text_color(accent ? S.accentInk : active ? S.text : S.dim).child(text));
}

// A quiet figure on a row: streak, "Not due", sub-item progress.
export function badge(S, text, tip) {
  return div()
    .flex_none()
    .text_size(10.2)
    .text_color(S.dim)
    .when(typeof tip === "string", (el) => el.tooltip(tip))
    .child(text);
}

// A filled button: "primary" (ink on paper), "danger" (a destructive
// confirm), or "quiet" (a bordered second choice).
export function button(S, { id, text, tone = "primary", onClick, grow = false, height = 34 }) {
  const bg = tone === "primary" ? S.solid : tone === "danger" ? S.danger : S.subCardBg;
  const ink = tone === "primary" ? S.solidInk : tone === "danger" ? S.dangerInk : S.text;
  const el = h_flex().h(height).px(12).items_center().justify_center().gap(6).rounded(8).bg(bg);
  if (grow) el.flex_1();
  if (tone === "quiet") el.border_1().border_color(S.cardBorder);
  return press(el, id, onClick, { hoverBg: bg, hoverColor: ink }).when(typeof text === "string", (b) => b.accessibility_label(text)).child(
    div().min_w(0).truncate().text_size(12).font_medium().text_color(ink).child(text),
  );
}

// A quiet text button with no box: "Clear done", "Not now".
export function linkButton(S, { id, text, tip, label, onClick, color = S.muted }) {
  return press(h_flex().h(22).px(6).items_center().rounded(5), id, onClick, {
    hoverBg: S.hover,
    activeBg: S.selected,
    activeOpacity: 0.65,
  })
    .when(typeof tip === "string", (el) => el.tooltip(tip))
    .accessibility_label(typeof label === "string" ? label : text)
    .child(div().text_size(10.5).text_color(color).child(text));
}

export function stepButton(S, id, glyph, onClick, label) {
  return press(
    h_flex()
      .size(SIZE.step)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(6)
      .bg(S.inputBg)
      .border_1()
      .border_color(S.inputBorder),
    id,
    onClick,
    { hoverBg: S.hover, hoverColor: S.text, activeBg: S.selected, activeOpacity: 0.8 },
  )
    .when(typeof label === "string", (el) => el.accessibility_label(label))
    .child(div().text_size(13).text_color(S.text).child(glyph));
}

// Minus, value, plus.
export function stepper(S, { idDec, idInc, value, onDec, onInc, width = 28, labelDec, labelInc }) {
  return h_flex()
    .items_center()
    .gap(4)
    .child(stepButton(S, idDec, GLYPH.minus, onDec, labelDec))
    .child(
      h_flex()
        .w(width)
        .flex_none()
        .justify_center()
        .child(div().text_size(11.5).font_medium().text_color(S.text).child(String(value))),
    )
    .child(stepButton(S, idInc, GLYPH.plus, onInc, labelInc));
}

// One choice of a segmented control.
export function segment(S, { id, text, active, onClick }) {
  return press(
    h_flex()
      .h(SIZE.step)
      .px(9)
      .items_center()
      .justify_center()
      .rounded(6)
      .bg(active ? S.accent : S.inputBg)
      .border_1()
      .border_color(active ? S.accent : S.inputBorder),
    id,
    onClick,
    { hoverBg: active ? S.accent : S.hover, hoverColor: active ? S.accentInk : S.text, activeOpacity: 0.55 },
  )
    .accessibility_label(text)
    .child(div().text_size(11).font_medium().text_color(active ? S.accentInk : S.muted).child(text));
}

export function toggle(S, { id, on, onClick, label }) {
  return press(
    h_flex()
      .w(34)
      .h(19)
      .rounded(10)
      .p(2)
      .items_center()
      .bg(on ? S.accent : S.cardBorder)
      .when(on, (el) => el.justify_end())
      .when(!on, (el) => el.justify_start()),
    id,
    onClick,
    { hoverBg: on ? S.accent : S.cardBorder, activeOpacity: 0.55 },
  )
    .when(typeof label === "string", (el) => el.accessibility_label(label))
    .child(div().size(15).rounded_full().bg(S.panelBg));
}

// The frame around a retained text state.
export function inputRow(S, state, { id, height = SIZE.input, label } = {}) {
  const row = h_flex()
    .h(height)
    .px(10)
    .gap(6)
    .items_center()
    .rounded(9)
    .bg(S.inputBg)
    .border_1()
    .border_color(S.inputBorder);
  if (id) row.id(id);
  const input = Input.new(state).flex_1().h_full().text_size(12).text_color(S.text);
  if (typeof label === "string") input.accessibility_label(label);
  return row.child(input);
}

// A one-line message with up to two actions: undo, retry, dismiss.
export function banner(S, { id, tone = "info", text, actionId, actionText, onAction, dismissId, dismissText, onDismiss }) {
  const danger = tone === "danger";
  const el = h_flex()
    .w_full()
    .items_center()
    .gap(8)
    .px(10)
    .py(8)
    .rounded(10)
    .bg(S.subCardBg)
    .border_1()
    .border_color(danger ? S.danger : S.selectedBorder)
    .child(div().size(6).rounded_full().flex_none().bg(danger ? S.danger : S.accent))
    .child(div().flex_1().min_w(0).text_size(11).text_color(S.text).child(text));
  if (id) el.id(id);
  if (actionText) {
    el.child(
      press(
        h_flex().h(24).px(9).items_center().rounded(6).bg(S.accent),
        actionId,
        onAction,
        { hoverBg: S.accent, hoverColor: S.accentInk },
      ).child(div().text_size(11).font_medium().text_color(S.accentInk).child(actionText)),
    );
  }
  if (dismissText) {
    el.child(linkButton(S, { id: dismissId, text: dismissText, onClick: onDismiss }));
  }
  return el;
}
