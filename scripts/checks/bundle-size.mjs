// The plugin every user downloads may not grow without a visible decision.
//
//   npm run bundle        builds main.js, then runs this
//
// bundle-size.json holds main.js's budget in bytes. Past it the build fails,
// and the way on is less code (what serves one device or one app belongs in
// an extension: CONTRIBUTING.md, "Device support and extensions"), or a
// raised budget in the same pull request, where the reviewer sees it.
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = path.resolve(here, "../../main.js");
const { "main.js": budget } = JSON.parse(readFileSync(path.join(here, "bundle-size.json"), "utf8"));

if (!existsSync(bundle)) {
  console.error("bundle-size: main.js is missing; run `npm run bundle`.");
  process.exit(1);
}
const size = statSync(bundle).size;
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
if (size <= budget) {
  console.log(`bundle-size: ok (main.js ${kb(size)} of ${kb(budget)}, ${kb(budget - size)} left)`);
  process.exit(0);
}
console.error(
  `bundle-size: main.js is ${kb(size)}, ${kb(size - budget)} over its budget of ${kb(budget)}.\n` +
    "  Make it smaller (code for one device or one app belongs in an extension), or raise\n" +
    "  the budget in scripts/checks/bundle-size.json in the same pull request.",
);
process.exit(1);
