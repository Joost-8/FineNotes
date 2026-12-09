import esbuild from "esbuild";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { builtinModules } from "node:module";
import { copyArtifacts, resolveDeployDir } from "./scripts/deploy-target.mjs";
import { STRINGLESS_WORKERS, packPlugin, packedWorkerModule } from "./scripts/build/pack.mjs";

const banner = `/*
FineNotes — bundled plugin output. Do not edit directly.
Source: https://github.com/Joost-8/FineNotes
FineNotes is licensed under the GNU General Public License v3.0 or later.

${readFileSync(new URL("./THIRD_PARTY_NOTICES.txt", import.meta.url), "utf8")}
*/`;

const production = process.argv[2] === "production";
const deployDir = resolveDeployDir();
// A stamp for the deploy log below, so each copy into the vault can be told
// apart. It is not bundled: a release rebuilt from its tag stays
// byte-identical, which the community-directory review checks.
const now = new Date();
const p2 = (n) => String(n).padStart(2, "0");
const buildId = production
  ? "release"
  : `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}` +
    `-${p2(now.getHours())}${p2(now.getMinutes())}${p2(now.getSeconds())}`;

// Copy artifacts into the configured vault plugin folder after each successful
// build. In watch mode this fires on every rebuild, giving an edit -> vault
// (-> iCloud -> iPad) loop.
const deployPlugin = {
  name: "finenotes-deploy",
  setup(build) {
    build.onEnd((result) => {
      if (!deployDir || result.errors.length > 0) return;
      copyArtifacts(deployDir);
      console.log(`[finenotes] deployed ${buildId} → ${deployDir}`);
    });
  },
};

// `import source from "worker:./worker"` gives the module bundled on its own
// as a string, to start as a Web Worker from a Blob URL (src/build.d.ts).
// The string is packed (scripts/build/pack.mjs) and unpacks when the client
// module that imports it first runs, which is always through `import()`.
const stringless = new Set(STRINGLESS_WORKERS.map((file) => resolve(file)));

// MathJax is 1.8 MB: it is downloaded on the first equation
// (src/canvas/mathjax-asset.ts), never bundled into main.js.
const noMathJax = {
  name: "finenotes-no-mathjax",
  setup(build) {
    build.onResolve({ filter: /^mathjax-full/ }, (args) => ({
      errors: [
        {
          text: `${args.importer} reaches MathJax: it belongs in the downloaded worker (scripts/mathjax-runtime.mjs), not main.js`,
        },
      ],
    }));
  },
};

const inlineWorker = {
  name: "finenotes-inline-worker",
  setup(build) {
    build.onResolve({ filter: /^worker:/ }, (args) => ({
      path: resolve(args.resolveDir, args.path.slice("worker:".length)),
      namespace: "inline-worker",
    }));
    build.onLoad({ filter: /.*/, namespace: "inline-worker" }, async (args) => {
      const entry = /\.[cm]?[jt]s$/.test(args.path) ? args.path : `${args.path}.ts`;
      const worker = await packedWorkerModule(entry, {
        minify: production,
        stringless: stringless.has(resolve(entry)),
      });
      return {
        contents: worker.contents,
        loader: "js",
        resolveDir: resolve("src/model"),
        watchFiles: worker.inputs.map((file) => resolve(file)),
      };
    });
  },
};

/**
 * Whether Grape (models/grape-2.0.bin) is bundled into main.js. The plugin
 * downloads it on first use (src/view/grape-files.ts); while it is bundled,
 * the plugin also writes the bundled copy to <plugin>/handwriting/ in the
 * background, so people who update never download it. The bridge release
 * (2.4.0) shipped with it; it is off since, because a main.js over 5 MB
 * cannot sync on Obsidian Sync's Standard plan and the directory's review
 * warns about it (RELEASE.md, "Grape bundle"). FINENOTES_BUNDLE_GRAPE=1
 * builds with it.
 */
const BUNDLE_GRAPE = process.env.FINENOTES_BUNDLE_GRAPE === "1";

/**
 * "Help improve Grape" (src/view/grape-sharing.ts): built only with
 * FINENOTES_SHARING=1. Releases are built with it (release.yml, Joost
 * 2026-11-16); a plain local build carries none of it.
 */
const SHARING = process.env.FINENOTES_SHARING === "1";
/**
 * Where it sends (FINENOTES_SHARING_ENDPOINT, e.g. ".../grape-ink/v1"). Only
 * from the builder's environment: the repository names no server, and a
 * sharing build without an address has no sharing (view/sharing-load.ts).
 */
const SHARING_ENDPOINT = process.env.FINENOTES_SHARING_ENDPOINT ?? "";

const context = await esbuild.context({
  banner: { js: banner },
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtinModules,
    ...builtinModules.map((m) => `node:${m}`),
  ],
  format: "cjs",
  target: "es2020",
  // CHANGELOG.md is bundled as text for the in-app "What's new" modal, and
  // the word list (models/words.txt) for the misread-word underlining; the
  // handwriting model as base64 while BUNDLE_GRAPE is on (not "binary":
  // see src/view/grape-bundle.ts).
  loader: { ".md": "text", ".txt": "text", ".bin": "base64" },
  define: {
    __FINENOTES_BUNDLE_GRAPE__: JSON.stringify(BUNDLE_GRAPE),
    __FINENOTES_SHARING__: JSON.stringify(SHARING),
    // Only a build with the feature carries the address.
    __FINENOTES_SHARING_ENDPOINT__: JSON.stringify(SHARING ? SHARING_ENDPOINT : ""),
  },
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  outfile: "main.js",
  minify: production,
  plugins: [noMathJax, packPlugin(process.cwd()), inlineWorker, deployPlugin],
});

if (production) {
  await context.rebuild();
  await context.dispose();
  // Obsidian Sync's Standard plan does not sync a file over 5 MB, and the
  // directory's review warns about one; keep room under it (RELEASE.md,
  // "Bundle size"). A Grape bridge build is over it on purpose. CI and the
  // gates build without "Help improve Grape"; the release build has it and
  // is ~40 KB larger, so the budget leaves room for that too.
  const bytes = statSync("main.js").size;
  const budget = 4_900_000;
  console.log(`[finenotes] main.js is ${(bytes / 1e6).toFixed(2)} MB (budget ${budget / 1e6} MB)`);
  if (bytes > budget && !BUNDLE_GRAPE) {
    console.error('[finenotes] main.js is over its budget: see RELEASE.md, "Bundle size"');
    process.exit(1);
  }
} else {
  await context.watch();
}
