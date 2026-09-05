import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    /*
      **Scratch copies of this repo, which are not this repo.** A git worktree
      lives under `.claude/worktrees/<name>/` and holds a whole checkout —
      `src`, `scripts` and, once anything has been built in it, its own `.next`.
      The ignore above is anchored at the root and does not match a nested one,
      so a single leftover worktree turned `npm run lint` from clean into 610
      errors and 18,567 warnings, none of them about this project's code.
      Found 2026-08-25, after the `/admin/brackets` split ran in one.
    */
    ".claude/**",
  ]),
]);

export default eslintConfig;
