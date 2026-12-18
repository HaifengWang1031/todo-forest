// The mod's data directory layout, shared by the state store and the
// credential file so the two never drift apart. pathsFor() takes the home
// directory so the credential store can resolve the same layout for an
// injected home instead of repeating the path literals.

import { appHome } from "herdr";

export function pathsFor(homeDir) {
  const dataDir = homeDir + "/data/todo-forest";
  return {
    dataDir,
    statePath: dataDir + "/state.json",
    backupDir: dataDir + "/backups",
    credentialsDir: dataDir,
    credentialsPath: dataDir + "/habitica.json",
  };
}

const current = () => pathsFor(appHome());
export const dataDir = () => current().dataDir;
export const statePath = () => current().statePath;
export const backupDir = () => current().backupDir;
export const credentialsDir = () => current().credentialsDir;
export const credentialsPath = () => current().credentialsPath;
