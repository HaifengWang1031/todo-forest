// One cleanup path for the Habitica credential form: clears the typed values,
// focus, validation error and editor flag, and drops a pending disconnect
// confirmation. Connect, cancel-edit, the settings card and the controller all
// call this so no caller forgets one of the flags.

// The Habitica part of the panel's UI state (ui.habitica): the connect form,
// its editor/focus/error and the disconnect prompt.
export function defaultHabiticaUi() {
  return {
    connecting: false,
    editingHabitica: false,
    habiticaFocus: null,
    confirmDisconnect: false,
    habiticaFormError: null,
    ryaChecked: {},
  };
}

export function resetHabiticaForm(app) {
  const ui = app?.ui?.habitica;
  if (!ui) return;
  ui.editingHabitica = false;
  ui.habiticaFocus = null;
  ui.habiticaFormError = null;
  ui.confirmDisconnect = false;
  app.habiticaUserInput?.blur?.();
  app.habiticaTokenInput?.blur?.();
  app.habiticaUserInput?.set_value("");
  app.habiticaTokenInput?.set_value("");
}
