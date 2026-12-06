import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  {
    // Obsidian's plugin-review scanner lints type-aware (e.g. unbound-method);
    // some disable directives exist for its rules and are "unused" locally.
    linterOptions: { reportUnusedDisableDirectives: "off" },
  },
  {
    ignores: [
      "main.js",
      "coverage/**",
      // The downloaded MathJax worker, built by scripts/mathjax-runtime.mjs (gitignored).
      "build/**",
      "node_modules/**",
      // Agent worktrees live here, each a full copy of the repo (gitignored).
      ".claude/**",
      // Promo videos and their editor scripts (gitignored; not the plugin).
      "content creation/**",
      "**/*.mjs",
      // The UI gallery is private tooling, gitignored here and shared through the
      // maintainer's own repo; CI never sees it. A worktree that holds a copy
      // must lint the same files CI does.
      "scripts/ui-gallery/**",
      // UI gallery output and Obsidian's extracted files (gitignored).
      "scripts/ui-gallery/.cache/**",
      "scripts/ui-gallery/out/**",
      "scripts/ui-gallery/pulled/**",
      "scripts/ui-gallery/pdf-harness/out/**",
      "scripts/ui-gallery/embed-harness/out/**",
      "scripts/ui-gallery/graph-harness/out/**",
      "scripts/ui-gallery/showcase/out/**",
      "scripts/ui-gallery/perf-harness/out/**",
      // The speech runtime's build folder and output (gitignored).
      "scripts/whisper-runtime/.build/**",
      "scripts/whisper-runtime/out/**",
      // The handwriting rig's Python environments and outputs (gitignored).
      "research/**/.venv*/**",
      "research/**/out/**",
      "*.config.ts",
      "*.config.mts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    files: ["src/**/*.ts", "tests/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      eqeqeq: ["error", "smart"],
    },
  },
);
