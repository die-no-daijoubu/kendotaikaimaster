import { CalendarClock } from "lucide-react";

import { formatLong } from "@/lib/dates";
import { setPreviewDateAction } from "./settings/preview-date-actions";

/**
 * The bar that says the calendar is lying.
 *
 * **This is the preview that most needs one.** A rehearsal announces itself in
 * the year on every screen; a role preview removes menu entries you notice
 * missing. A date preview changes *nothing you can see* — the landing page
 * reads exactly as it always does, the Register button is simply there or not
 * — so the only thing standing between an organizer and "registration is open,
 * I checked" is this bar.
 *
 * It names the date rather than saying "a preview", because the mistake it
 * guards is temporal and "February 3" is the fact that dispels it.
 */
export function PreviewDateBar({ date }: { date: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-warn/50 bg-warn/10 px-4 py-2 text-sm">
      <CalendarClock className="size-4 shrink-0 text-warn" aria-hidden />
      <p className="min-w-0">
        <strong className="font-semibold">
          Drawn as {formatLong(date)} — not today.
        </strong>{" "}
        <span className="text-muted-foreground">
          Registration windows are read against that date, so what is open here may not be open
          yet. Nobody else sees this, and nothing submitted is priced by it.
        </span>
      </p>
      <form action={setPreviewDateAction} className="ml-auto shrink-0">
        <input type="hidden" name="date" value="" />
        <button
          type="submit"
          className="rounded-md border border-warn/50 px-3 py-1 font-medium hover:bg-warn/20"
        >
          Back to today
        </button>
      </form>
    </div>
  );
}
