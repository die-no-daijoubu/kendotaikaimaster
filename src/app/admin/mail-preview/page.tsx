import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/roles";
import {
  invoiceDue,
  registrationConfirmation,
  registrationEdited,
  registrationReinstated,
  registrationWithdrawn,
  refundRecorded,
  signInLink,
  dojoRosterLink,
  dojoContactAdded,
  type MailContent,
} from "@/lib/mail-templates";
import { SEED_SETTINGS } from "@/lib/seed/event";

export const metadata = { title: "Mail template preview" };

/**
 * Every implemented mail template, rendered with sample data.
 *
 * Pure — the same functions `npm run verify:mail` asserts against, called
 * here with fixed sample input instead of real registrations. No send, no
 * Resend, no Firestore, so this page cannot leak a real address and costs
 * nothing to load. If a template exists here without a matching row on
 * `/admin/info`, or a flow there without a template here, one of them is out
 * of date — see MAIL_FLOWS in `lib/system-info.ts`.
 */
export default async function MailPreviewPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const BASE = {
    year: "2026",
    days: SEED_SETTINGS.days,
    venues: SEED_SETTINGS.venues,
    manageUrl: "https://example.org/register/manage",
    contactEmail: "organiser@example.org",
  };

  const participant = {
    name: "Kei Watanabe",
    detail: "Sunday tournament · Men's 3 Dan",
    lineItems: [
      { priceItemId: "day-sun", label: "Sunday tournament", quantity: 1, unitAmountCents: 5000, amountCents: 5000 },
      { priceItemId: "meal-sun-lunch", label: "Sunday lunch", quantity: 1, unitAmountCents: 1800, amountCents: 1800 },
    ],
    subtotalCents: 6800,
    feeWaived: false,
  };

  const messages: { flow: string; content: MailContent }[] = [
    {
      flow: "registration-confirmation",
      content: registrationConfirmation({
        ...BASE,
        participants: [participant],
        totalCents: 6800,
        paymentReference: "8XY12345AB678901C",
      }),
    },
    {
      flow: "registration-edited",
      content: registrationEdited({
        ...BASE,
        participantName: "Kei Watanabe",
        changes: [{ field: "Division", from: "Men's 3 Dan", to: "Men's 4 Dan and above" }],
      }),
    },
    {
      flow: "registration-cancelled",
      content: registrationWithdrawn({
        ...BASE,
        participantName: "Kei Watanabe",
        kind: "cancelled",
        refundDueCents: 6800,
      }),
    },
    {
      flow: "registration-withdrawn",
      content: registrationWithdrawn({ ...BASE, participantName: "Kei Watanabe", kind: "withdrawn" }),
    },
    {
      flow: "registration-reinstated",
      content: registrationReinstated({ ...BASE, participantName: "Kei Watanabe", amountDueCents: 5000 }),
    },
    {
      flow: "invoice",
      content: invoiceDue({
        ...BASE,
        participantNames: ["Kei Watanabe"],
        amountCents: 6800,
        lineItems: participant.lineItems,
        payUrl: "https://example.org/register/checkout/cart-1",
        isTopUp: false,
      }),
    },
    {
      flow: "refund-recorded",
      content: refundRecorded({
        ...BASE,
        participantName: "Kei Watanabe",
        amountCents: 1800,
        reason: "Dropped Sunday lunch.",
      }),
    },
    {
      flow: "dojo-roster-link",
      content: dojoRosterLink({
        ...BASE,
        dojoName: "Sample Dojo",
        url: "https://example.org/dojo/sample-token",
        recipientEmail: "rep@example.org",
        deadline: "2026-10-15",
      }),
    },
    {
      flow: "dojo-contact-added",
      content: dojoContactAdded({
        year: BASE.year,
        dojoName: "Sample Dojo",
        addedName: "Co-lead Name",
        addedEmail: "colead@example.org",
        byName: "Rep Name",
        byEmail: "rep@example.org",
        totalContacts: 2,
        dojosUrl: "https://example.org/admin/dojos",
      }),
    },
    {
      flow: "registrant-sign-in",
      content: signInLink({ ...BASE, url: "https://example.org/register?token=abc" }),
    },
  ];

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Mail template preview</h1>
        <p className="text-sm text-muted-foreground">
          Sample data, not real registrations. Nothing here sends anything. See{" "}
          <Link href="/admin/info" className="underline">
            System info
          </Link>{" "}
          for what actually triggers each of these and who receives it.
        </p>
      </header>

      {messages.map((m) => (
        <Card key={m.flow}>
          <CardHeader>
            <CardTitle className="font-mono text-sm">{m.flow}</CardTitle>
            <CardDescription>{m.content.subject}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div
              className="rounded-md border bg-white p-2"
              dangerouslySetInnerHTML={{ __html: m.content.html }}
            />
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">Plain text</summary>
              <pre className="mt-2 whitespace-pre-wrap rounded-md border bg-muted p-3 text-xs">
                {m.content.text}
              </pre>
            </details>
          </CardContent>
        </Card>
      ))}
    </main>
  );
}
