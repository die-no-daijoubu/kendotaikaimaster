import { getTournamentYear } from "@/lib/config";
import { buildPrivacyNotice } from "@/lib/privacy-notice";
import { getSettings } from "@/lib/tournament";
import { PageHeading, SectionHeading } from "../program-chrome";

export const metadata = {
  title: "Privacy",
  description: "What we collect when you register, why, how long we keep it, and how to ask for it back.",
};

export const revalidate = 3600;

/**
 * The published privacy notice.
 *
 * Assembled by `lib/privacy-notice.ts` rather than typed out, so that the half
 * of it which describes the software is generated from the same knowledge the
 * registration form has and cannot drift from it. This file only renders.
 *
 * **It does not pretend to be finished when it is not.** Where the organisers
 * have not answered the questions no program can answer for them — who is
 * legally responsible, how long waivers are kept — the page says so, in place,
 * where a reader can see it. That is deliberately embarrassing: a notice
 * quietly stating a retention period nobody chose would be a promise made on
 * the organisers' behalf, in public, and the visible gap is what gets it
 * filled in.
 *
 * No publish switch. Unlike every other page under `(program)`, this one is not
 * gated on `settings.published` — a notice that is only visible once somebody
 * remembers to turn it on is not a notice.
 */
export default async function PrivacyPage() {
  const year = await getTournamentYear();
  const settings = await getSettings(year);

  const notice = buildPrivacyNotice({
    settings,
    // Read here rather than in the pure module, and reported as configured
    // rather than as intended — whether a partial address reaches a third party
    // depends on what this deployment actually has set.
    geocoderEnabled: Boolean(process.env.GOOGLE_MAPS_API_KEY),
  });

  return (
    <div className="space-y-8">
      <PageHeading
        title="Your personal information"
        lead="What we ask for when you register, why we ask, how long we keep it, and how to get it back or have it removed."
      />

      {notice.unanswered.length > 0 && (
        <section className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm font-medium">This notice is not finished.</p>
          <p className="text-sm text-muted-foreground">
            The organisers of {notice.eventName} still need to answer the following.
            Until they do, please treat the rest of this page as a description of
            how the system works rather than as a complete policy.
          </p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {notice.unanswered.map((q) => (
              <li key={q}>— {q}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <SectionHeading>Who holds your information</SectionHeading>
        <p className="text-sm">
          {notice.entityName ? (
            <>
              <strong className="font-medium">{notice.entityName}</strong>, which runs{" "}
              {notice.eventName}.
            </>
          ) : (
            <>
              The organisation running {notice.eventName}. It has not been named here
              yet — see above.
            </>
          )}
        </p>
        {notice.entityAddress && <p className="text-sm">{notice.entityAddress}</p>}
        {notice.contactEmail && (
          <p className="text-sm">
            Questions about your personal information go to{" "}
            <a className="underline underline-offset-4" href={`mailto:${notice.contactEmail}`}>
              {notice.contactEmail}
            </a>
            .
          </p>
        )}
      </section>

      <section className="space-y-3">
        <SectionHeading>What we ask for, and why</SectionHeading>
        <dl className="space-y-3">
          {notice.collected.map((field) => (
            <div key={field.label} className="space-y-0.5">
              <dt className="text-sm font-medium">{field.label}</dt>
              <dd className="text-sm text-muted-foreground">{field.why}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="space-y-3">
        <SectionHeading>If the competitor is under 18</SectionHeading>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            A child&rsquo;s entry is made by their parent or guardian, not by the
            child. The registration form asks an adult to enter themselves first
            and then add the children they are registering, or to say that they
            are a parent registering children without competing themselves.
          </p>
          <p>
            We ask for the guardian&rsquo;s name, email and phone number so we can
            reach a parent about their child on the day, and so there is a record
            of who gave consent. The waiver for a child is signed by their
            guardian.
          </p>
          <p>
            In anything we publish — the programme, the participant list, the
            results — a child appears as an initial and a surname, never a full
            given name.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <SectionHeading>How long we keep it</SectionHeading>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-2 pr-4 font-medium">What</th>
                <th className="py-2 pr-4 font-medium">How long</th>
                <th className="py-2 font-medium">Why</th>
              </tr>
            </thead>
            <tbody>
              {notice.retention.map((row) => (
                <tr key={row.what} className="border-b last:border-0 align-top">
                  <td className="py-2 pr-4">{row.what}</td>
                  <td className="py-2 pr-4">
                    {row.unanswered ? (
                      <span className="text-destructive">Not yet decided</span>
                    ) : (
                      row.howLong
                    )}
                  </td>
                  <td className="py-2 text-muted-foreground">{row.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <SectionHeading>Who else receives it</SectionHeading>
        <dl className="space-y-3">
          {notice.recipients.map((r) => (
            <div key={r.name} className="space-y-0.5">
              <dt className="text-sm font-medium">{r.name}</dt>
              <dd className="text-sm text-muted-foreground">{r.what}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-muted-foreground">
          We do not sell your information, and we do not share it with anyone else
          for their own purposes.
        </p>
      </section>

      <section className="space-y-3">
        <SectionHeading>What you can ask us for</SectionHeading>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            <strong className="font-medium text-foreground">A copy of what we hold.</strong>{" "}
            We will send you a document listing every field we have about you, who
            else received it, and what we cannot see from here — such as backups
            and any spreadsheet already sent to a volunteer.
          </p>
          <p>
            <strong className="font-medium text-foreground">A correction.</strong>{" "}
            You can
            change most of your own entry from the link in your confirmation email
            while registration is open, and we will correct anything else.
          </p>
          <p>
            <strong className="font-medium text-foreground">Removal.</strong>{" "}
            We will
            remove your personal details — your address, phone number, date of
            birth, guardian details and contact information. Your result and the
            record that you competed stay, because those are the event&rsquo;s own
            history and are already public. Your signed waiver and the payment
            record are kept for as long as the table above says, because we may
            need them.
          </p>
          <p>
            Ask by emailing{" "}
            {notice.contactEmail ? (
              <a className="underline underline-offset-4" href={`mailto:${notice.contactEmail}`}>
                {notice.contactEmail}
              </a>
            ) : (
              "the organisers"
            )}
            . We may ask you to confirm your identity first, so that nobody else
            can request or delete your information.
          </p>
          <p>
            PayPal keeps its own record of any payment you made, and that is not
            ours to delete.
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <SectionHeading>How it is kept safe</SectionHeading>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            Your registration is stored in this event&rsquo;s own database, which no
            browser can read directly — every read goes through the organisers&rsquo;
            signed-in server. Only organisers can see contact details, and every
            change to your entry is recorded with who made it.
          </p>
          <p>
            We never see or store your card number. If you pay online, PayPal takes
            the payment.
          </p>
        </div>
      </section>

      {notice.lastReviewed && (
        <p className="text-xs text-muted-foreground">
          This notice was last reviewed on {notice.lastReviewed}.
        </p>
      )}
    </div>
  );
}
