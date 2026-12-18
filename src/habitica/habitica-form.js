// One cleanup path for the Habitica credential form: clears the typed values,
// focus, validation error and editor flag, and drops a pending disconnect
// confirmation. Connect, cancel-edit, the settings card and the controller all
// call this so no caller forgets one of the flags.

export function resetHabiticaForm(app) {
  if (!app || !app.ui) return;
  app.ui.editingHabitica = false;
  app.ui.habiticaFocus = null;
  app.ui.habiticaFormError = null;
  app.ui.confirmDisconnect = false;
  app.habiticaUserInput?.blur?.();
  app.habiticaTokenInput?.blur?.();
  app.habiticaUserInput?.set_value("");
  app.habiticaTokenInput?.set_value("");
}
