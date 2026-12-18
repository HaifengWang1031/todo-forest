// Species picker actions: the open flag lives in UI state, while choosing a
// species changes the persisted setting for the next session. A running
// session keeps the species it was started with on the active record.
import { cleanSpecies } from "../focus/plant.js";

export function setSpeciesOpen(app, open, cx) {
  const next = open === true;
  if (app.ui.speciesOpen === next) return;
  app.ui.speciesOpen = next;
  cx?.notify();
}

export function chooseSpecies(app, species, cx) {
  const next = cleanSpecies(species);
  app.ui.speciesOpen = false;
  if (app.state.settings.species === next) {
    cx?.notify();
    return;
  }
  app.state.settings.species = next;
  app.commit(cx);
}
