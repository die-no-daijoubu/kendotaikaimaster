import { isWithin } from "@/lib/dates";
import type { DateString, RegistrationWindow } from "@/types";

/**
 * Which registration window is open, and therefore what a registrant may buy.
 *
 * Pure and date-in, so it can be checked without waiting for April. The
 * server resolves this from today's date on every pricing decision — a client
 * claiming regular-window prices during the late window is simply ignored.
 */

export type RegistrationState =
  /** Before anything opens. */
  | { status: "before"; next: RegistrationWindow }
  | { status: "open"; window: RegistrationWindow }
  /** Between two windows — regular has closed, late has not yet begun. */
  | { status: "between"; previous: RegistrationWindow; next: RegistrationWindow }
  /** Everything has closed. */
  | { status: "closed"; last: RegistrationWindow }
  /** No windows configured at all. */
  | { status: "unconfigured" };

function byOpening(a: RegistrationWindow, b: RegistrationWindow) {
  return a.opensAt.localeCompare(b.opensAt);
}

export function resolveRegistrationState(
  windows: RegistrationWindow[],
  date: DateString
): RegistrationState {
  if (!windows?.length) return { status: "unconfigured" };

  const sorted = [...windows].sort(byOpening);

  // An open window wins even if windows overlap; the earliest one is used, so
  // a misconfiguration cannot silently charge the higher late fee.
  const open = sorted.find((w) => isWithin(date, w.opensAt, w.closesAt));
  if (open) return { status: "open", window: open };

  const next = sorted.find((w) => date < w.opensAt);
  const past = sorted.filter((w) => date > w.closesAt);

  if (next && !past.length) return { status: "before", next };
  if (next && past.length) {
    return { status: "between", previous: past[past.length - 1], next };
  }
  return { status: "closed", last: sorted[sorted.length - 1] };
}

/** Convenience: the window whose rules apply, or null when nothing is open. */
export function activeWindow(
  windows: RegistrationWindow[],
  date: DateString
): RegistrationWindow | null {
  const state = resolveRegistrationState(windows, date);
  return state.status === "open" ? state.window : null;
}

/** Whether a given event day can still be registered for right now. */
export function dayIsAvailable(
  windows: RegistrationWindow[],
  date: DateString,
  dayId: string
): boolean {
  const w = activeWindow(windows, date);
  return Boolean(w && w.allowedDayIds.includes(dayId));
}

/** Whether meals can still be ordered. Catering closes with the regular window. */
export function mealsAvailable(windows: RegistrationWindow[], date: DateString): boolean {
  return activeWindow(windows, date)?.mealsEnabled ?? false;
}
