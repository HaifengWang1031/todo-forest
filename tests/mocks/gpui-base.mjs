import { createElement } from "./element.mjs";

export const h_flex = () => createElement("h_flex");
export const v_flex = () => createElement("v_flex");

// Controlled Popover: records the slots, renders the trigger always and the
// content only while open, and simulates the trigger press reporting the
// opposite open state to on_open_change.
export const Popover = {
  new(id) {
    const el = createElement("popover", {
      componentId: id,
      openState: false,
      triggerEl: null,
      contentEl: null,
      onChange: null,
    });
    el.open = (value) => {
      el.openState = value === true;
      return el;
    };
    el.on_open_change = (fn) => {
      el.onChange = fn;
      return el;
    };
    el.anchor = (value) => {
      el.anchorValue = value;
      return el;
    };
    el.trigger = (trigger) => {
      el.triggerEl = trigger;
      el._children.push(trigger);
      if (trigger && trigger.handlers) {
        trigger.handlers.click.push((_event, cx) => {
          if (el.onChange) el.onChange(!el.openState, cx);
        });
      }
      return el;
    };
    el.content = (content) => {
      el.contentEl = content;
      if (el.openState) el._children.push(content);
      return el;
    };
    return el;
  },
};

// Retained text state: enough of gpui-base's InputState for the mod's use —
// value, focus, the change/submit/focus/blur events, and release.
export class InputState {
  static new(opts = {}) {
    return new InputState(opts);
  }
  constructor(opts = {}) {
    this.opts = opts;
    this._value = String(opts.value ?? "");
    this.handlers = {};
    this.focused = false;
    this.released = false;
  }
  value() {
    return this._value;
  }
  set_value(v) {
    this._value = String(v ?? "");
  }
  set_masked(masked) {
    this.masked = !!masked;
  }
  focus() {
    if (this.focused) return;
    this.focused = true;
    for (const fn of this.handlers.focus ?? []) fn({}, {});
  }
  blur() {
    if (!this.focused) return;
    this.focused = false;
    for (const fn of this.handlers.blur ?? []) fn({}, {});
  }
  on(ev, fn) {
    (this.handlers[ev] ||= []).push(fn);
    return true;
  }
  release() {
    this.released = true;
    this.handlers = {};
    return true;
  }
}

export const Input = {
  new(state) {
    return createElement("input", { state });
  },
};
