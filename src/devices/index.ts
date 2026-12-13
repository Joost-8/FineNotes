/**
 * Every device FineNotes knows by its model. PURE.
 *
 * To add one: a file beside this one exporting a {@link DeviceProfile}, its
 * test in `tests/devices/`, and its line here (CONTRIBUTING.md, "Device
 * support and extensions").
 */

import { BOOX } from "./boox";
import { type DeviceProfile, findProfile } from "./profile";
import { VIWOODS } from "./viwoods";

export const DEVICE_PROFILES: readonly DeviceProfile[] = [BOOX, VIWOODS];

/** The profile `model` belongs to, or null for a device FineNotes does not know. */
export function profileFor(model: string | null | undefined): DeviceProfile | null {
  return findProfile(DEVICE_PROFILES, model);
}
