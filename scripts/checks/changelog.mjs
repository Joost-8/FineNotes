// A change a plugin user can notice gets a line under `## [Unreleased]` in
// CHANGELOG.md: the release notes are cut from that section.
//
//   npm run check:changelog                           against origin/main
//   npm run check:changelog -- --base origin/other    against another branch
//   npm run check:changelog -- --head <commit>        a commit instead of the working tree
//
// It lists the files under src/ (and styles.css) this branch changed since it
// parted from the base, and fails when any changed while the [Unreleased]
// section stayed the same. A change with nothing for users to notice (a
// refactor, tests, a build tweak) carries the pull request label
// "no changelog"; CI then sets CHANGELOG_NOT_NEEDED=1 and the check passes.
// It passes with a note when it cannot compare (a shallow clone, no such base).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { changelogMissing } from "./lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const base = option("--base", "origin/main");
const head = option("--head", null);

const git = (...gitArgs) => {
  const result = spawnSync("git", gitArgs, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return result.status === 0 ? result.stdout : null;
};
const pass = (message) => {
  console.log(message);
  process.exit(0);
};

if (process.env.CHANGELOG_NOT_NEEDED === "1") {
  pass('changelog: ok (labelled "no changelog")');
}
const baseTip = git("rev-parse", "--verify", "--quiet", `${base}^{commit}`)?.trim();
if (!baseTip) {
  pass(
    `note: changelog skipped: no ${base} here to compare with ` +
      "(git fetch origin, or name a branch with --base).",
  );
}
const mergeBase = git("merge-base", head ?? "HEAD", base)?.trim();
if (!mergeBase) {
  pass(`note: changelog skipped: no merge-base with ${base}.`);
}

// Committed changes since the branch parted, plus (without --head) what is
// changed but not yet committed, so the check means the same before a commit.
const committed = git("diff", "--name-only", mergeBase, head ?? "HEAD") ?? "";
const pending = head ? "" : (git("diff", "--name-only", "HEAD") ?? "");
const changed = [...new Set(`${committed}\n${pending}`.split(/\r?\n/).filter(Boolean))];

const changelogBefore = git("show", `${mergeBase}:CHANGELOG.md`) ?? "";
const changelogAfter = head
  ? (git("show", `${head}:CHANGELOG.md`) ?? "")
  : readFileSync(path.join(root, "CHANGELOG.md"), "utf8");

const missing = changelogMissing({ changed, changelogBefore, changelogAfter });
if (missing.length === 0) {
  pass("changelog: ok");
}
const listed = missing.slice(0, 8).map((file) => `    ${file}`);
if (missing.length > 8) listed.push(`    (and ${missing.length - 8} more)`);
console.error(
  `changelog: this branch changes what users get, but CHANGELOG.md's [Unreleased] section has no new line:\n` +
    `${listed.join("\n")}\n\n` +
    "  Add one line under ## [Unreleased] (Added, Changed or Fixed), in words a user\n" +
    "  understands. If users notice nothing (a refactor, tests only), a maintainer adds\n" +
    '  the pull request label "no changelog" instead.\n',
);
process.exit(1);
