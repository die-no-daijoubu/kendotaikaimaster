/**
 * Node ESM resolve hook for the verify-*.mjs scripts.
 *
 * Invoke through `npm run tsnode -- scripts/verify-x.mjs`, which supplies the
 * flags this needs. One of them is not obvious: `--conditions=react-server`.
 * Without it, `import "server-only"` resolves to the package's default entry,
 * whose entire job is to throw — the marker that keeps server modules off the
 * client would otherwise make them untestable too.
 *
 * Two things Node cannot do on its own:
 *
 *   1. `@/lib/foo` — a tsconfig path alias, meaningless to Node.
 *   2. `./bar` with no extension — resolved by Next and tsc, not by Node.
 *
 * Rather than make the application source deviate from its own conventions in
 * order to be testable, this teaches the loader both. The checks then run
 * against the *shipped* modules; a script that imported a copy of the logic
 * would prove nothing about the logic that actually runs.
 *
 * The hook body has to be a string because `register()` loads it in a separate
 * module context that cannot close over anything here.
 */
import { register } from "node:module";

const SRC = new URL("../src/", import.meta.url).href;

register(
  "data:text/javascript," +
    encodeURIComponent(`
      import { statSync } from "node:fs";

      const SRC = ${JSON.stringify(SRC)};
      const CANDIDATES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

      // Must be a FILE, not merely something that exists — "@/types" names a
      // directory that is real, and returning it produces ERR_UNSUPPORTED_DIR_IMPORT
      // instead of falling through to "@/types/index.ts".
      function firstExisting(base) {
        for (const ext of CANDIDATES) {
          const href = base + ext;
          try {
            if (statSync(new URL(href)).isFile()) return href;
          } catch {}
        }
        return null;
      }

      export async function resolve(specifier, context, nextResolve) {
        if (specifier.startsWith("@/")) {
          const found = firstExisting(new URL(specifier.slice(2), SRC).href);
          if (!found) throw new Error("Cannot resolve " + specifier + " under src/");
          return nextResolve(found, context);
        }

        try {
          return await nextResolve(specifier, context);
        } catch (err) {
          if (specifier.startsWith(".") && context.parentURL) {
            const found = firstExisting(new URL(specifier, context.parentURL).href);
            if (found) return nextResolve(found, context);
          }
          throw err;
        }
      }
    `),
  import.meta.url
);
