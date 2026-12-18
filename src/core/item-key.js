// The stable key shared by a todo/daily row, its expanded editor and the
// retained inputs made for it. Kept in core as a shared contract so the input
// lifecycle does not depend on a view module.

export const itemKey = (kind, id) => kind + ":" + id;

// The three retained input slots each item can own, keyed under its itemKey.
export const ITEM_INPUT_SLOTS = ["rename", "note", "sub"];

export const itemInputKey = (slot, kind, id) => slot + ":" + itemKey(kind, id);
