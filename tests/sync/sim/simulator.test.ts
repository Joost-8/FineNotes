import { describe, expect, it } from "vitest";
import { checkScenario, generateEvents, type SyncProfile } from "./fabric";
import { shrinkEvents } from "./shrinker";

const PROFILES: readonly SyncProfile[] = [
  "obsidian-sync",
  "icloud",
  "gdrive",
  "syncthing",
  "adversarial",
];

describe("deterministic multi-device fault-injecting sync simulator (P1–P7)", () => {
  it("converges with zero data loss, zero resurrection, and zero false locks across 200 seeds", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const profile = PROFILES[seed % PROFILES.length];
      const deviceCount = 2 + (seed % 3); // 2, 3, or 4 devices
      const events = generateEvents(seed, deviceCount, 45, profile);
      const failure = checkScenario(deviceCount, events);
      if (failure !== null) {
        const tag = failure.slice(0, 2);
        const minimal = shrinkEvents(events, (cand) => {
          const res = checkScenario(deviceCount, cand);
          return res !== null && res.startsWith(tag);
        });
        throw new Error(
          `Seed ${seed} (${profile}, ${deviceCount} devices) failed: ${failure}\nMinimal (${minimal.length} steps): ${JSON.stringify(minimal)}`,
        );
      }
    }
  }, 30_000);

  it("shrinks a failing event trace down to its minimal counterexample via ddmin", () => {
    const trace = Array.from({ length: 40 }, (_, i) => i);
    // Synthetic failure requiring both step 7 and step 29.
    const shrunk = shrinkEvents(trace, (cand) => cand.includes(7) && cand.includes(29));
    expect(shrunk).toEqual([7, 29]);
  });
});
