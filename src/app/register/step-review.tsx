"use client";

import * as React from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatCents, ZEROED_BECAUSE } from "@/lib/pricing";
import type { Quote } from "@/lib/registration";

import { quoteAction } from "./actions";
import { Problems, StepHeading } from "@/components/step-chrome";
import type { toQuote } from "./form-model";

/**
 * Step 5 — review and pay. Unchanged from the three-stage form.
 *
 * Nothing is priced in the browser. This step asks the server what the cart
 * costs and renders the answer, so the number somebody agrees to is produced by
 * the same `priceCart` call that will charge them. That is also what makes it
 * the honest place for the food to appear: whatever
 * `lib/meal-allocation.ts` decided about which portion hangs on whom, the lines
 * below are what will actually be billed.
 */

export interface ReviewStepProps {
  /**
   * The cart as `quoteAction` wants it — one `toQuote` per person, already
   * carrying that person's share of the party's food order.
   *
   * Built by the caller rather than from drafts here, because the *same* array
   * has to go to `submitRegistrationAction`: a review that priced something
   * other than what is submitted is the one failure this step exists to
   * prevent.
   */
  participants: ReturnType<typeof toQuote>[];
  onBack: () => void;
  backLabel: string;
  onSubmit: () => void;
  busy: boolean;
  problems: string[];
  dryRunWindows?: { id: string; label: string }[];
  defaultWindowId: string;
}

export function ReviewStep({
  participants,
  onBack,
  backLabel,
  onSubmit,
  busy,
  problems,
  dryRunWindows,
  defaultWindowId,
}: ReviewStepProps) {
  /**
   * Which window an organizer is pricing against, when nothing is open.
   *
   * Seeded from the window the page already stood in — the nearest one — so the
   * first figure shown is the honest "what will this cost when it opens" and
   * the other two are a deliberate second question.
   */
  const [asWindowId, setAsWindowId] = React.useState(defaultWindowId);
  /**
   * The quote, **stamped with the window it was priced against**.
   *
   * Carried together rather than as two pieces of state so that "this figure is
   * out of date" is *derived* — switching window makes `priced.for` disagree
   * with `asWindowId` and the spinner comes back on the next render, with no
   * setState in the effect and no frame showing last window's total under this
   * window's label. That is the whole reason for the wrapper.
   */
  const [priced, setPriced] = React.useState<{ for: string; quote: Quote } | null>(null);

  // Priced once, on arrival. The answers cannot change while this step is
  // showing — going back to edit anything returns here and re-prices.
  React.useEffect(() => {
    let cancelled = false;
    void quoteAction(participants, dryRunWindows ? asWindowId : undefined).then((result) => {
      if (!cancelled) setPriced({ for: asWindowId, quote: result });
    });
    return () => {
      cancelled = true;
    };
  }, [participants, asWindowId, dryRunWindows]);

  const quote = priced && priced.for === asWindowId ? priced.quote : null;

  /**
   * The dry-run strip — organizers only, and only when nothing is open.
   *
   * It says **what it is not** as loudly as what it is. The figure below it is
   * a real total from the real price list, which is the whole point and also
   * the risk: an organizer who reads it as "registration is open" has learned
   * the opposite of the truth.
   */
  const windowPicker = dryRunWindows ? (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      <p className="text-sm">
        <strong className="font-semibold">Dry run.</strong>{" "}
        <span className="text-muted-foreground">
          Nothing is open, so this is priced as if a window were. Real prices, real rules —
          nobody can actually submit this.
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        {dryRunWindows.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => setAsWindowId(w.id)}
            disabled={w.id === asWindowId}
            className="rounded-md border px-3 py-1 text-sm transition-colors hover:bg-muted disabled:pointer-events-none disabled:bg-muted disabled:font-medium"
          >
            {w.label}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  if (!quote) {
    return (
      <div className="space-y-4">
        {windowPicker}
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Working out the total…
        </p>
      </div>
    );
  }

  if (!quote.ok) {
    return (
      <div className="space-y-4">
        {windowPicker}
        <Problems problems={quote.problems} />
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft className="size-4" />
          Back
        </Button>
      </div>
    );
  }

  const rejected = quote.participants.flatMap((p) => p.rejected);

  return (
    <div className="space-y-6">
      {windowPicker}

      <StepHeading title="Review">Priced at {quote.windowLabel.toLowerCase()} rates.</StepHeading>

      <div className="space-y-4">
        {quote.participants.map((person, index) => (
          <div key={index} className="rounded-lg border p-4">
            <p className="font-medium">{person.name || `Participant ${index + 1}`}</p>

            <table className="mt-3 w-full text-sm">
              <tbody>
                {person.lineItems.map((line, i) => (
                  <tr key={i}>
                    <td className="py-1 pr-4">
                      {line.label}
                      {line.optionLabel && (
                        <span className="text-muted-foreground"> · {line.optionLabel}</span>
                      )}
                      {line.quantity > 1 && (
                        <span className="text-muted-foreground"> ×{line.quantity}</span>
                      )}
                      {/* A line at zero that is not simply free says why, or a
                          receipt reading "Sunday tournament $0.00" looks like a
                          mistake somebody should write in about. */}
                      {line.zeroedBecause && (
                        <span className="text-muted-foreground">
                          {" "}
                          · {ZEROED_BECAUSE[line.zeroedBecause]}
                        </span>
                      )}
                    </td>
                    <td className="py-1 text-right tabular-nums">
                      {formatCents(line.amountCents)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t font-medium">
                  <td className="pt-2">Subtotal</td>
                  <td className="pt-2 text-right tabular-nums">
                    {formatCents(person.subtotalCents)}
                  </td>
                </tr>
              </tbody>
            </table>

            {person.feeWaived && (
              <p className="mt-3 rounded-md bg-accent/15 px-3 py-2 text-xs">
                {/* Says which of the three routes applied. "Because someone typed
                    their name into Configuration" is a different answer from
                    "because they are 8 Dan", and an organizer asks in April
                    about a cart built in February. */}
                Fees waived —{" "}
                {person.waiver.waived && person.waiver.because === "rank"
                  ? "you are 7 Dan or above and are a guest of the tournament."
                  : person.waiver.waived && person.waiver.because === "shogo"
                    ? "your grade and shogo title make you a guest of the tournament."
                    : "you are an invited guest of the tournament."}{" "}
                {/* Read off the priced cart rather than the waiver rule: this
                    component never sees the rule, and a sentence about what was
                    charged should be derived from what was charged. */}
                {person.lineItems.some((l) => l.amountCents > 0)
                  ? "Meals are still charged."
                  : "Meals are covered too."}
              </p>
            )}
          </div>
        ))}
      </div>

      {rejected.length > 0 && (
        <div className="rounded-lg border border-accent/50 bg-accent/10 p-3 text-sm">
          <p className="font-medium">Some things could not be included:</p>
          <ul className="mt-1 space-y-1 text-xs">
            {rejected.map((r, i) => (
              <li key={i}>
                {r.label} — {r.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-baseline justify-between rounded-lg border bg-muted/40 p-4">
        <span className="font-medium">Total</span>
        <span className="text-xl font-semibold tabular-nums">
          {formatCents(quote.totalCents)}
        </span>
      </div>

      <Problems problems={problems} />

      {/*
        On the last step, beside the button that submits it — not in a footer.
        The point of a privacy notice is that somebody can read it *before*
        handing over an address and a child's date of birth, and a link in the
        chrome of every page is one nobody reads at the moment it matters.
      */}
      <p className="text-xs text-muted-foreground">
        What happens to the details you have entered — what is kept, for how
        long, who else receives it, and how to have it removed — is set out in{" "}
        <a
          className="underline underline-offset-4"
          href="/privacy"
          target="_blank"
          rel="noreferrer"
        >
          our privacy notice
        </a>
        . It opens in a new tab, so you will not lose this form.
      </p>

      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          <ArrowLeft className="size-4" />
          {backLabel}
        </Button>
        <Button onClick={onSubmit} disabled={busy} size="lg">
          {busy && <Loader2 className="size-4 animate-spin" />}
          {quote.totalCents === 0 ? "Confirm registration" : "Continue to payment"}
        </Button>
      </div>
    </div>
  );
}
