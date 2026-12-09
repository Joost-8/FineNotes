// Everything CI runs, as one fast command to run before a pull request.
//
//   npm run gates                          every step in parallel; stops on first failure
//   npm run gates -- --only lint,test      just these steps
//   npm run gates -- --skip build          all but these
//   npm run gates -- --keep-going          run them all, then say which failed
//   npm run gates -- --serial              run one step at a time in CI order
//   npm run gates -- --no-cache            drop tool caches before running
//   npm run gates -- --list                the step names
//
// Each step's whole output goes to node_modules/.cache/gates/<step>.log; the
// console gets one line per step as it finishes. A failure prints the end of
// that step's log and where the log is. The steps are in gates-lib.mjs.
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  STEPS,
  lastLines,
  noteLines,
  parseGateArgs,
  parseScriptCommand,
  scheduleSteps,
  selectSteps,
  stepLine,
} from "./gates-lib.mjs";

const TAIL = 40;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheDir = path.join(root, "node_modules", ".cache");
const logDir = path.join(cacheDir, "gates");
const stepNames = STEPS.map((step) => step.name).join(", ");
const require = createRequire(import.meta.url);

const TOOL_PACKAGES = {
  eslint: "eslint",
  prettier: "prettier",
  stylelint: "stylelint",
  tsc: "typescript",
  vitest: "vitest",
};

const options = parseGateArgs(process.argv.slice(2));
const { steps, unknown } = selectSteps(STEPS, options);
if (options.help) {
  console.log(
    "npm run gates [-- --only a,b] [-- --skip a,b] [-- --keep-going] [-- --serial] [-- --no-cache] [-- --list]\n" +
      `Steps, in order: ${stepNames}`,
  );
  process.exit(0);
}
if (options.list) {
  for (const step of STEPS) console.log(`${step.name.padEnd(18)}npm run ${step.script}`);
  process.exit(0);
}
if (options.errors.length > 0 || unknown.length > 0 || steps.length === 0) {
  for (const error of options.errors) console.error(`gates: ${error}`);
  if (unknown.length > 0) console.error(`gates: no step called ${unknown.join(", ")}`);
  if (steps.length === 0) console.error("gates: nothing left to run");
  console.error(`gates: the steps are ${stepNames}`);
  process.exit(2);
}

if (options.noCache) {
  for (const name of ["eslint", "eslint-review", "prettier", "tsc"]) {
    rmSync(path.join(cacheDir, name), { recursive: true, force: true });
  }
}

const packageScripts = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).scripts;
const binCache = new Map();

function resolveToolBin(cmd) {
  if (binCache.has(cmd)) return binCache.get(cmd);
  const pkg = TOOL_PACKAGES[cmd];
  if (!pkg) return null;
  try {
    const pkgJsonPath = require.resolve(`${pkg}/package.json`);
    const meta = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
    const rel = typeof meta.bin === "string" ? meta.bin : meta.bin?.[cmd];
    const resolved = rel ? path.resolve(path.dirname(pkgJsonPath), rel) : null;
    binCache.set(cmd, resolved);
    return resolved;
  } catch {
    binCache.set(cmd, null);
    return null;
  }
}

/** Resolves a step to a direct Node spawn when possible, avoiding shell/npm.cmd overhead. */
function resolveSpawn(step) {
  const parsed = parseScriptCommand(packageScripts[step.script]);
  if (parsed) {
    if (parsed.cmd === "node") {
      return { file: process.execPath, args: parsed.args, shell: false };
    }
    const bin = resolveToolBin(parsed.cmd);
    if (bin) {
      return { file: process.execPath, args: [bin, ...parsed.args], shell: false };
    }
  }
  return { file: `npm run ${step.script}`, args: [], shell: true };
}

mkdirSync(logDir, { recursive: true });
const started = Date.now();
const failed = [];
const active = new Set();
let aborted = false;

function runStep(step) {
  return new Promise((resolve) => {
    const logPath = path.join(logDir, `${step.name}.log`);
    const log = openSync(logPath, "w");
    const stepStarted = Date.now();
    const spec = resolveSpawn(step);
    const child = spawn(spec.file, spec.args, {
      cwd: root,
      shell: spec.shell,
      stdio: ["ignore", log, log],
    });
    active.add(child);
    let spawnError = null;
    child.on("error", (error) => {
      spawnError = error;
    });
    child.on("close", (code) => {
      active.delete(child);
      if (spawnError) writeSync(log, `\ngates: could not run the step: ${spawnError.message}\n`);
      closeSync(log);
      // If we killed this step because an earlier step failed, stay quiet about it.
      if (aborted && code !== 0 && !failed.some((entry) => entry.step === step)) {
        resolve();
        return;
      }
      const ok = code === 0 && !spawnError;
      console.log(stepLine(step.name, ok, (Date.now() - stepStarted) / 1000));
      const output = readFileSync(logPath, "utf8");
      for (const note of noteLines(output)) console.log(`  ${note}`);
      if (!ok) {
        failed.push({ step, logPath, output });
        if (!options.keepGoing && !aborted) {
          aborted = true;
          for (const other of active) {
            try {
              other.kill();
            } catch {
              /* already gone */
            }
          }
        }
      }
      resolve();
    });
  });
}

const queue = options.serial ? [...steps] : scheduleSteps(steps);
const concurrency = options.serial
  ? 1
  : Math.min(queue.length, Math.max(2, Math.min(6, Math.floor(os.cpus().length / 2))));

let next = 0;
async function worker() {
  while (!aborted && next < queue.length) {
    const step = queue[next++];
    await runStep(step);
  }
}

await Promise.all(Array.from({ length: concurrency }, worker));

const seconds = Math.round((Date.now() - started) / 1000);
if (failed.length > 0) {
  if (!options.keepGoing) {
    const first = failed[0];
    console.log(`\n--- last ${TAIL} lines of ${first.step.name} ---`);
    console.log(lastLines(first.output, TAIL));
    console.log(`--- full log: ${first.logPath} ---`);
  }
  console.error(
    `\ngates: FAILED at ${failed.map(({ step }) => step.name).join(", ")} after ${seconds}s`,
  );
  if (options.keepGoing) {
    for (const { step, logPath } of failed) console.error(`  ${step.name}: ${logPath}`);
  }
  process.exit(1);
}
const left = STEPS.filter((step) => !steps.includes(step)).map((step) => step.name);
console.log(
  left.length === 0
    ? `\ngates: all ${steps.length} steps passed in ${seconds}s`
    : `\ngates: ${steps.length} of ${STEPS.length} steps passed in ${seconds}s (not run: ${left.join(", ")})`,
);
