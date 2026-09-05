import { CalendarClock } from "lucide-react";

import { formatLong } from "@/lib/dates";
import type { RegistrationWindow } from "@/types";
import { setPreviewDateAction } from "./preview-date-actions";

/**
 * "What will the public see on February 3?"
 *
 * The dry run's other half. The alternative an organizer reaches
 * for otherwise is editing the window dates to see what happens — which the
 * organizers have forbidden in writing, because the landing page reads those
 * dates and would announce that registration is open.
 *
 * **The offered dates are derived from the windows themselves**, not typed.
 * Every date that matters is a boundary: the day a window opens, the day after
 * it closes. A free-text box would mostly produce dates on which nothing
 * changes, and would bury the four that do.
 *
 * It changes what is *drawn* and nothing else. Submitting a registration is
 * still priced against the server's own date — see `resolvePreviewDate`.
 */
export function PreviewDatePanel({
  windows,
  active,
  today,
}: {
  windows: RegistrationWindow[];
  active: string | null;
  today: string;
}) {
  /**
   * The boundaries, in order, deduplicated, and never today itself.
   *
   * "The day after it closes" is the interesting one for a close: on
   * `closesAt` the window is still open, and what an organizer wants to check
   * is what the page says once it is not.
   */
  const dayAfter = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    return next.toISOString().slice(0, 10);
  };

  const marks = [
    ...windows.map((w) => ({ date: w.opensAt, label: `${w.label} opens` })),
    ...windows.map((w) => ({ date: dayAfter(w.closesAt), label: `after ${w.label}` })),
  ]
    .filter((m) => m.date !== today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((m, i, all) => all.findIndex((o) => o.date === m.date) === i);

  if (!marks.length && !active) return null;

  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-2 font-medium">
          <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
          See the site on another date
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Draws the landing page, the menu and the registration form as they will read on that
          day, so you can check a window opens when you think it does — without moving the dates,
          which would announce it. Only you see it, and nothing you submit is priced by it.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {marks.map((m) => (
          <form key={m.date} action={setPreviewDateAction}>
            <input type="hidden" name="date" value={m.date} />
            <button
              type="submit"
              disabled={m.date === active}
              className="rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-muted disabled:pointer-events-none disabled:bg-muted disabled:font-medium"
            >
              {formatLong(m.date)} — {m.label}
            </button>
          </form>
        ))}

        {active && (
          <form action={setPreviewDateAction}>
            <input type="hidden" name="date" value="" />
            <button
              type="submit"
              className="rounded-md border border-warn/50 px-3 py-1.5 text-sm font-medium hover:bg-warn/20"
            >
              Back to today
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
