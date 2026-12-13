/**
 * Viwoods e-ink tablets (#505). PURE.
 *
 * They carry the maker's name in the model: an AiPaper Mini reports
 * "Viwoods AiPaper Mini". Every Viwoods is an e-ink one.
 */

import type { DeviceProfile } from "./profile";

export const VIWOODS: DeviceProfile = {
  id: "viwoods",
  name: "Viwoods",
  maintainer: "KingArthur10",
  screen: "eink",
  matches: (model) => /^viwoods\b/.test(model),
};
