import { BRAND } from "@/lib/branding";
import { eventYear } from "@/lib/events-store";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle, Lock, Pencil, PenLine } from "lucide-react";

import { getTournamentYear } from "@/lib/config";
import { formatLong, today } from "@/lib/dates";
import { needsWaiver } from "@/lib/dojo-entry";
import { formatCents } from "@/lib/pricing";
import { getRegistrantCarts, getRegistrantRegistrations } from "@/lib/registration";
import { resolveRegistrationState } from "@/lib/registration-window";
import { canActAsRegistrant, getSession } from "@/lib/session";
import { getDivisions, getSettings } from "@/lib/tournament";
import type { Cart, Registration } from "@/types";

export const metadata = { title: "Your registration" };
export const dynamic = "force-dynamic";

/**
 * Everything this person has entered, and what can still be changed.
 *
 * Listed per *registration* rather than per cart, because a cart is a payment
 * and a registration is a person — and "change my daughter's division" is a
 * sentence about a person. Carts appear only where they carry money that is
 * still owed.
 */
export default async function ManagePage() {
  const session = await getSession();
  if (!canActAsRegistrant(session)) {
    redirect("/register/sign-in?from=%2Fregister%2Fmanage");
  }

  const year = await getTournamentYear();
  /*
   * What the headings print. For an event whose id is not its year the
   * threaded key is that id, which read at the top of the
   * registration form. A no-op for every ordinary event.
   */
  const shownYear = await eventYear(year);
  const [settings, divisions, registrations, carts] = await Promise.all([
    getSettings(year),
    getDivisions(year),
    getRegistrantRegistrations(year, session!.uid),
    getRegistrantCarts(year, session!.uid),
  ]);

  const state = settings
    ? resolveRegistrationState(settings.registrationWindows, today())
    : { status: "unconfigured" as const };
  const editable = state.status === "open";

  const cartsById = new Map(carts.map((c) => [c.id, c]));
  const dayLabels = new Map(
    (settings?.days ?? []).map((d) => [d.id, d.label.split("—")[0].trim() || d.label])
  );
  const divisionName = (id?: string) => divisions.find((d) => d.id === id)?.name;

  // Money still owed after an edit. The registration itself is already updated
  // — this is the difference somebody has not come back to pay.
  const outstanding = carts.filter(
    (c) => c.parentCartId && c.status !== "paid" && c.status !== "void"
  );

  /*
   * Entries a club entered that nobody has signed yet.
   *
   * Given its own banner above the list rather than left to the badge on each
   * row, because this is the one thing on this page somebody may not know they
   * have to do: they did not fill the form in, so nothing about the page is
   * familiar and a quiet pill among four others is not a request. The badge
   * stays as well — the banner says there is something outstanding, the badge
   * says which person.
   *
   * Shown whether or not registration is still open. `editable` gates changing
   * an entry; signing is not a change, and an unsigned waiver on the Friday of
   * the event is exactly when this matters most.
   */
  const unsigned = registrations.filter((r) => needsWaiver(r));

  return (
    <main className="min-h-svh bg-background">
      <header className="border-b bg-brand-primary text-brand-primary-foreground">
        <div className="mx-auto flex max-w-3xl items-baseline justify-between gap-4 px-4 py-5 sm:px-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-widest text-brand-accent">
              {BRAND.name} {shownYear}
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight">Your registration</h1>
          </div>
          <span className="truncate text-sm text-white/70">{session!.email}</span>
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        {!editable && (
          <p className="flex gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
            <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>
              {state.status === "closed"
                ? `Registration closed on ${formatLong(state.last.closesAt)}.`
                : state.status === "before"
                  ? `Registration opens ${formatLong(state.next.opensAt)}.`
                  : "Registration is not open at the moment."}{" "}
              The registration deadline has passed. Please email{" "}
              {settings?.contactEmail ?? "the organizers"} to request any changes.
            </span>
          </p>
        )}

        {outstanding.length > 0 && (
          <div className="rounded-lg border border-accent/60 bg-accent/10 p-4">
            <p className="flex gap-2 text-sm font-medium">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              A change you made left an amount outstanding
            </p>
            <ul className="mt-2 space-y-2 text-sm">
              {outstanding.map((cart) => (
                <li key={cart.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="tabular-nums">{formatCents(cart.totalCents)} due</span>
                  <Link
                    href={`/register/checkout/${cart.id}`}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                  >
                    Pay now
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/*
          A muted panel with a primary border rather than a primary tint.
          `check-contrast` refuses `bg-primary/N` within reach of a
          `text-primary-foreground`, and it is right to: that foreground is an
          inverse that cannot stand on the page by itself, so a reader has to
          work out which of the two backgrounds each piece of text is on. The
          border carries the emphasis and the button keeps its full-strength
          surface. It also stops this competing with the outstanding-payment
          banner directly above, which is already tinted.
        */}
        {unsigned.length > 0 && (
          <div className="rounded-lg border border-primary/60 bg-muted/40 p-4">
            <p className="flex gap-2 text-sm font-medium">
              <PenLine className="mt-0.5 size-4 shrink-0" />
              {unsigned.length === 1
                ? "One entry still needs a signed waiver"
                : `${unsigned.length} entries still need a signed waiver`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Your club entered these. A waiver has to be signed by the person it covers, or by a
              parent or guardian for anyone under 18.
            </p>
            <ul className="mt-3 space-y-2 text-sm">
              {unsigned.map((registration) => (
                <li
                  key={registration.id}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {registration.firstName} {registration.lastName}
                  </span>
                  <Link
                    href={`/register/manage/${registration.id}/waiver`}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground"
                  >
                    Read and sign
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {registrations.length === 0 ? (
          <div className="space-y-3 rounded-lg border p-6 text-center">
            <p className="text-sm text-muted-foreground">
              No registrations completed yet.
            </p>
            {editable && (
              <Link
                href="/register"
                className="inline-flex rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              >
                Register now
              </Link>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {registrations.map((registration) => (
              <RegistrationRow
                key={registration.id}
                registration={registration}
                cart={cartsById.get(registration.cartId)}
                editable={editable}
                dayLabels={dayLabels}
                individual={divisionName(registration.individualDivisionId)}
                team={divisionName(registration.teamDivisionId)}
              />
            ))}
          </div>
        )}

        {editable && registrations.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Need to add a minor?{" "}
            <Link
              /**
               * **A minor's entry, and only a minor's**.
               *
               * This link has now been three things. made it "Start
               * another registration", pointing at a blank form carrying the
               * dojo forward. then made *everyone after the first
               * card a minor*, and concluded that a second
               * submission is only ever right for another adult — who should be
               * registering themselves — and repointed it at
               * `/register/manage/<id>`.
               *
               * That conclusion was right about adults and wrong about where a
               * child gets added. The edit page renders **one** participant and
               * `updateRegistration` mutates **one** registration; there was
               * nothing on it that could add anybody, so the offer was a dead
               * end. It was found by somebody who answered it by typing "Add
               * Minor Pls" into the notes field.
               *
               * So the link comes back to the form, narrowed to the case it
               * names: `minors=1` seeds the registrant as not attending, which
               * makes every card a minor's. The dojo still carries forward.
               * `registrations` is sorted ascending by `createdAt`, so the last
               * is the one just finished.
               *
               * It is a second cart. A new person is a new entry, priced at the
               * window open now — not a top-up on a registration that is
               * already paid for.
               */
              href={`/register?dojo=${encodeURIComponent(
                registrations[registrations.length - 1].dojoId
              )}&minors=1`}
              className="underline underline-offset-4"
            >
              Add them here
            </Link>
            .
          </p>
        )}
      </div>
    </main>
  );
}

function RegistrationRow({
  registration,
  cart,
  editable,
  dayLabels,
  individual,
  team,
}: {
  registration: Registration;
  cart?: Cart;
  editable: boolean;
  dayLabels: Map<string, string>;
  individual?: string;
  team?: string;
}) {
  const days = registration.dayIds.map((id) => dayLabels.get(id) ?? id).join(", ");
  const unpaid = cart && cart.status !== "paid";

  return (
    <div className="rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            {registration.firstName} {registration.lastName}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {[days, individual, team].filter(Boolean).join(" · ")}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-sm tabular-nums">{formatCents(registration.subtotalCents)}</span>
          {editable ? (
            <Link
              href={`/register/manage/${registration.id}`}
              className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              <Pencil className="size-3" />
              Change
            </Link>
          ) : (
            <Link
              href={`/register/manage/${registration.id}`}
              className="text-xs underline underline-offset-4"
            >
              View
            </Link>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <span
          className={
            registration.status === "confirmed"
              ? "rounded-full bg-primary/10 px-2 py-0.5 text-primary"
              : "rounded-full bg-muted px-2 py-0.5 text-muted-foreground"
          }
        >
          {registration.status === "confirmed" ? "Confirmed" : registration.status}
        </span>
        {needsWaiver(registration) && (
          <Link
            href={`/register/manage/${registration.id}/waiver`}
            className="rounded-full bg-warn px-2 py-0.5 text-warn-foreground underline-offset-2 hover:underline"
          >
            Waiver not signed
          </Link>
        )}
        {registration.feeWaived && (
          <span className="rounded-full bg-accent/20 px-2 py-0.5">Fees waived</span>
        )}
        {unpaid && (
          <Link
            href={`/register/checkout/${registration.cartId}`}
            className="rounded-full bg-destructive/10 px-2 py-0.5 text-destructive underline-offset-2 hover:underline"
          >
            Payment outstanding
          </Link>
        )}
      </div>
    </div>
  );
}
