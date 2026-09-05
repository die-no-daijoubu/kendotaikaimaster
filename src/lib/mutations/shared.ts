/**
 * The result shape and the guards every save below goes through.
 *
 * Split out of `mutations.ts`, which had grown past the point where it could
 * be read or edited cheaply. `index.ts` next door is a barrel, so every
 * importer is unchanged.
 */


import { getTournamentYear } from "@/lib/config";
import { requireAdmin, type Guard } from "@/lib/roles";
import { problems } from "@/lib/schemas";
import { z } from "zod";

/**
 * Every write the admin screens can make.
 *
 * One file, so the guard and the audit entry are impossible to forget: a
 * Server Function that writes Firestore directly would work perfectly and skip
 * both. Nothing outside here writes configuration.
 *
 * The contract with the UI is a plain result object rather than a thrown error.
 * A save that fails validation is an ordinary outcome — a mistyped price, a
 * date the wrong way round — and the organizer needs to see *which* field,
 * still holding everything else they typed. Throwing loses the form.
 */

export type SaveResult<T = undefined> =
  | { ok: true; value: T }
  | { ok: false; problems: string[] };

export const fail = (...messages: string[]): SaveResult<never> => ({ ok: false, problems: messages });

type SaveAuth = { ok: true; email: string; year: string } | { ok: false; problems: string[] };

async function authorize(guard: () => Promise<Guard<{ email: string }>>): Promise<SaveAuth> {
  const result = await guard();
  if (!result.ok) return { ok: false, problems: [result.error] };
  return { ok: true, email: result.session.email, year: await getTournamentYear() };
}

/**
 * One guard, and it was two between 2026-08-29 and 2026-09-03.
 *
 * The pair existed because the permissions design put prices, the fee waiver, the
 * payment fee rate, registration windows, settings, officials and divisions
 * behind `superadminSave`, leaving the schedule and what the schedule writes on
 * `adminSave`. Superadmin is gone — see `StaffRole` — and with it the
 * distinction those two names were drawing, so there is one helper again.
 *
 * **What that does and does not change.** Every save in `mutations/` writes
 * inside one event's tree: prices, divisions, settings, the schedule. An admin
 * could already reach all of them on the live deployment, because an admin was
 * the person the deployment belongs to. What is genuinely different is a
 * admin, who holds the top role inside their own event and can therefore edit
 * that event's prices — which is the point of the role. Nothing
 * here reaches outside an event, so nothing here wants
 * `requireGlobalAdmin()`; the two writes that do say so on their own line.
 */
export const adminSave = () => authorize(requireAdmin);

export function invalid(error: z.ZodError): SaveResult<never> {
  return { ok: false, problems: problems(error) };
}

// `lib/divisions.ts` owns it; imported for local use and re-exported so
// existing callers keep working.
import { divisionId } from "@/lib/divisions";
export { divisionId };

export function now(): string {
  return new Date().toISOString();
}
