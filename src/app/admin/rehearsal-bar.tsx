import { FlaskConical } from "lucide-react";

import { REHEARSAL_YEAR } from "@/lib/rehearsal";
import { setRehearsalAction } from "./settings/rehearsal-actions";

/**
 * The bar that says none of this is real.
 *
 * **It guards a different mistake from `ViewAsBar` and `PreviewBar`, and the
 * wording follows from that.** Those two protect against under-publishing —
 * seeing brackets on the public site and concluding they are live. This one
 * protects against something worse, because it is invisible: an organizer who
 * fixes the 2026 prices, or types in the flyer's rules, *while in the
 * rehearsal* has fixed nothing, and finds out in April. `createYear`'s own
 * comment already names the shape of it — "spends an afternoon editing last
 * year's prices and cannot tell, because the screens look identical."
 *
 * So the sentence that has to land is not "this is a preview". It is **nothing
 * here is real, and the live year is not what you are looking at.** The live
 * year is named, because "not 2026" is the fact somebody needs and "a rehearsal"
 * is not.
 *
 * Rendered in every layout — the organizer app, the public program, the
 * registration tree, the scorekeeper and the print sheets — because walking the
 * public pages is the entire point of the feature and because a rehearsal is
 * reachable from anywhere once the cookie is set.
 *
 * **Not on paper.** `print/layout.tsx` hides it, and says why: those routes
 * emit many pages and a bar in the flow reaches only the first. What marks a
 * printed sheet is its own heading — "2099 Championship".
 */
export function RehearsalBar({ liveYear }: { liveYear: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn/50 bg-warn/10 px-4 py-2 text-sm">
      <FlaskConical className="size-4 shrink-0 text-warn" aria-hidden />
      <p className="min-w-0">
        <strong className="font-semibold">
          Rehearsal — this is {REHEARSAL_YEAR}, and none of it is real.
        </strong>{" "}
        <span className="text-muted-foreground">
          Nothing here counts, gets catered or reaches anybody. The {liveYear} tournament is
          untouched and is still what the public sees — so anything you fix here is not fixed
          there.
        </span>
      </p>
      <form action={setRehearsalAction} className="ml-auto shrink-0">
        <input type="hidden" name="year" value="" />
        <button
          type="submit"
          className="rounded-md border border-warn/50 px-3 py-1 font-medium hover:bg-warn/20"
        >
          Leave the rehearsal
        </button>
      </form>
    </div>
  );
}
