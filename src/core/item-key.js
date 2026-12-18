// The stable key shared by a todo/daily row, its expanded editor and the
// retained inputs made for it. Kept out of the views so the input lifecycle
// does not depend on a view module.

export const itemKey = (kind, id) => kind + ":" + id;
