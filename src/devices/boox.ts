/**
 * Onyx BOOX e-ink tablets (discussion #309). PURE.
 *
 * Android names them in `Build.MODEL` without the maker, so each pattern
 * must match the whole name: a phone such as "Redmi Note 12" never matches
 * "Note".
 */

import type { DeviceProfile } from "./profile";

const MODELS: readonly RegExp[] = [
  /^(onyx|boox)\b.*$/,
  /^note ?air ?\w*( ?c| ?plus| ?pro)?$/,
  /^note ?(max|x\d?|\d+\w?)( ?c| ?pro| ?plus)?$/,
  /^nova ?(air ?\d*|pro|\d+)( ?c| ?plus| ?pro)?$/,
  /^tab ?(ultra|x|mini)\w*( ?c| ?pro)*$/,
  /^go ?(color ?)?\d+(\.\d+)?( ?gen ?ii)?$/,
  /^(poke|leaf|palma|page|max ?lumi|kon-?tiki|darwin|lomonosov)\s?\d*[a-z]?( ?pro| ?c)?$/,
];

export const BOOX: DeviceProfile = {
  id: "boox",
  name: "Onyx BOOX",
  maintainer: "Joost-8",
  screen: "eink",
  matches: (model) => MODELS.some((pattern) => pattern.test(model)),
};
