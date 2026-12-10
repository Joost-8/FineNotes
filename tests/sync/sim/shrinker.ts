/**
 * Deterministic ddmin (delta debugging) counterexample shrinker for the
 * multi-device sync simulator (NEON-SYNC-REVIEW §5.1). Zero dependencies.
 */

export function shrinkEvents<E>(
  events: readonly E[],
  fails: (candidate: readonly E[]) => boolean,
): E[] {
  let current = [...events];
  if (current.length <= 1 || !fails(current)) return current;
  let granularity = 2;
  while (current.length >= 2) {
    const chunkSize = Math.max(1, Math.floor(current.length / granularity));
    let reduced = false;
    for (let i = 0; i < current.length; i += chunkSize) {
      const candidate = [...current.slice(0, i), ...current.slice(i + chunkSize)];
      if (candidate.length > 0 && fails(candidate)) {
        current = candidate;
        granularity = Math.max(2, granularity - 1);
        reduced = true;
        break;
      }
    }
    if (!reduced) {
      if (granularity >= current.length) break;
      granularity = Math.min(current.length, granularity * 2);
    }
  }
  return current;
}
