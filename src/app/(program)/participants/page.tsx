import { getProgramContext, getPublicParticipants } from "@/lib/program";
import { Empty, NotPublished, PageHeading } from "../program-chrome";

export const metadata = {
  title: "Participants",
  description: "Everyone entered, by dojo.",
};

/** Dynamic, not cached: a publish switch has to take effect on the next request. See /schedule. */
export const dynamic = "force-dynamic";

/**
 * Who has entered, by dojo — name, rank, club.
 *
 * **Three fields, and the list of what is not here is the design.** No email,
 * no phone, no address, no guardian, no age, no division, nothing about money.
 * `/print/participants` already drew that line for a sheet that gets
 * photocopied and left on a table; this is the same sheet permanently and
 * indexed by search engines, so the line is the floor rather than the answer.
 *
 * The one thing this adds over the printed sheet is that **everybody is named
 * by an initial and a surname** — "K. Oda", and "Tat. Kasai" where one initial
 * would not separate two people. A club abbreviation beside it does the rest.
 * It was the child's rule alone; the organizer asked for one
 * form across brackets, scores and this list, so a name reads the same wherever
 * somebody meets it. The rule is `NameIndex` in `lib/publication.ts` and
 * `lib/program.ts` applies it — this page renders strings and has no idea
 * whose they are, which is the point.
 *
 * A division is deliberately not shown. It is on the bracket, where it belongs
 * to a draw somebody is reading; here it would pair a child's club with their
 * age band on a permanent page for no gain.
 */
export default async function PublicParticipantsPage() {
  const context = await getProgramContext();
  if (!context.published.participants) {
    return <NotPublished what="participant list" year={context.displayYear} />;
  }

  const { dojos, total } = await getPublicParticipants(context);

  return (
    <>
      <PageHeading
        title="Participants"
        lead={
          total > 0
            ? `${total} ${total === 1 ? "person" : "people"} from ${dojos.length} ${
                dojos.length === 1 ? "dojo" : "dojos"
              }. Competitors under 18 are listed by first name and initial.`
            : undefined
        }
      />

      {dojos.length === 0 ? (
        <Empty>Nobody has registered for {context.displayYear} yet.</Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {dojos.map((dojo) => (
            <section key={dojo.dojoId} className="rounded-lg border bg-card p-4">
              <h2 className="flex items-baseline justify-between gap-2 border-b pb-2">
                <span className="min-w-0 truncate font-medium">{dojo.dojoName}</span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {dojo.dojoAbbrev}
                </span>
              </h2>
              <ul className="mt-2 space-y-1">
                {dojo.people.map((person, index) => (
                  <li
                    key={`${person.name}-${index}`}
                    className="flex items-baseline justify-between gap-3 text-sm"
                  >
                    <span className="min-w-0 truncate">{person.name}</span>
                    {person.rank && (
                      <span className="shrink-0 text-xs text-muted-foreground">{person.rank}</span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

    </>
  );
}
