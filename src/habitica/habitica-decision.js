// What one side did relative to the last agreed snapshot: push, pull,
// converge (both made the same change), none, or a conflict (both diverged;
// the local side wins).

export function decide(local, remote, base) {
  if (local === remote) return local === base ? "none" : "converge";
  const localChanged = local !== base;
  const remoteChanged = remote !== base;
  if (localChanged && !remoteChanged) return "push";
  if (!localChanged && remoteChanged) return "pull";
  return "conflict";
}
