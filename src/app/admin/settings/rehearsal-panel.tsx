import { FlaskConical } from "lucide-react";

import { REHEARSAL_YEAR } from "@/lib/rehearsal";
import { setRehearsalAction } from "./rehearsal-actions";

/**
 * Where a rehearsal is entered.
 *
 * On the settings page, beside the year controls, because a rehearsal *is* a
 * year and this is the screen where years are reasoned about. It is also the
 * screen `setActiveYear` refuses the rehearsal on, so the two live in sight of
 * each other: one says "you may look at it", the other says "and you may never
 * make it live".
 *
 * The copy carries the two facts an organizer needs before they click, and no
 * others. **What it is for** — a whole registration, form to receipt, without
 * the public seeing anything. **What it costs** — nothing done inside it is
 * real, which is the danger as much as the point.
 */
export function RehearsalPanel({
  liveYear,
  inRehearsal,
  exists,
}: {
  liveYear: string;
  inRehearsal: boolean;
  exists: boolean;
}) {
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-2 font-medium">
          <FlaskConical className="size-4 text-muted-foreground" aria-hidden />
          Rehearsal
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A whole separate tournament, {REHEARSAL_YEAR}, that only you can reach. Open its
          registration window and walk the form, the cart, the payment and an edit afterwards — the
          real pages, on the real site — while the public carries on seeing {liveYear} exactly as
          it is.
        </p>
      </div>

      {!exists ? (
        /*
         * No button, because there is nothing to enter. Entering a year that
         * does not exist gives every screen the "not configured yet" state,
         * which reads as an outage rather than as a missing step — the same
         * failure `setActiveYear` refuses an unconfigured year to avoid.
         */
        <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
          {REHEARSAL_YEAR} does not exist yet. Create it below, copying from {liveYear} — that
          brings the divisions, the dojos, the price list and the event shape across, and nothing
          that happened.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {inRehearsal ? (
              <>
                You are in it now. Everything you do — including anything you <em>fix</em> — lands
                in {REHEARSAL_YEAR} and not in {liveYear}.
              </>
            ) : (
              <>
                Nothing you do inside it counts, gets catered, reaches a bracket or emails
                anybody. It expires on its own after two hours.
              </>
            )}
          </p>

          <form action={setRehearsalAction}>
            <input type="hidden" name="year" value={inRehearsal ? "" : REHEARSAL_YEAR} />
            <button
              type="submit"
              className={
                inRehearsal
                  ? "rounded-md border border-warn/50 px-3 py-1.5 text-sm font-medium hover:bg-warn/20"
                  : "rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-muted"
              }
            >
              {inRehearsal ? "Leave the rehearsal" : `Work in ${REHEARSAL_YEAR}`}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
