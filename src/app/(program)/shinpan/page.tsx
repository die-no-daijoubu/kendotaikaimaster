import { getProgramContext, getPublicShinpan, type PublicPerson } from "@/lib/program";
import { CourtBadge, Empty, NotPublished, PageHeading, SectionHeading } from "../program-chrome";

export const metadata = {
  title: "Shinpan",
  description: "The referee panels, by court.",
};

/** Dynamic, not cached: a publish switch has to take effect on the next request. See /schedule. */
export const dynamic = "force-dynamic";

/**
 * Who is refereeing, and on which court.
 *
 * **This page stays up when a division goes offline**, and that is a rule in
 * `lib/publication.ts` rather than a decision here: a running order, a bracket
 * and a results table all go stale the moment a court reverts to paper, and who
 * is standing on that court does not. Hiding a referee's court while a court is
 * in trouble makes the afternoon worse — the panel is exactly who somebody
 * needs to find.
 *
 * Nobody here is abbreviated. The judging floor is 3 Dan and binds absolutely,
 * so there are no children on this list, and a referee is a named official of
 * the tournament — which is what the printed program has always made them.
 */
export default async function PublicShinpanPage() {
  const context = await getProgramContext();
  if (!context.published.shinpan) {
    return <NotPublished what="shinpan list" year={context.displayYear} />;
  }

  const { cho, courts, unassigned, total } = await getPublicShinpan(context);
  const assigned = courts.reduce((n, c) => n + c.panel.length + (c.shunin ? 1 : 0), 0);

  return (
    <>
      <PageHeading
        title="Shinpan"
        lead={
          total > 0
            ? `${total} referees, ${assigned} assigned to a court. The shunin leads each panel.`
            : undefined
        }
      >
        {cho && (
          <p className="text-sm">
            <span className="font-medium">Shunin:</span> {cho.name}
            {cho.rank && <span className="text-muted-foreground"> · {cho.rank}</span>}
          </p>
        )}
      </PageHeading>

      {total === 0 ? (
        <Empty>The shinpan list for {context.displayYear} has not been drawn up yet.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {courts.map((court) => (
            <section key={court.court} className="rounded-lg border bg-card p-4">
              <CourtBadge court={court.court} />
              {!court.shunin && court.panel.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">Not assigned yet.</p>
              ) : (
                <ul className="mt-3 space-y-1.5">
                  {court.shunin && <Person person={court.shunin} lead />}
                  {court.panel.map((person, index) => (
                    <Person key={`${person.name}-${index}`} person={person} />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {unassigned.length > 0 && (
        <section className="space-y-2">
          <SectionHeading>Not yet on a court</SectionHeading>
          <p className="text-sm text-muted-foreground">
            {unassigned.map((person) => person.name).join(" · ")}
          </p>
        </section>
      )}
    </>
  );
}

function Person({ person, lead }: { person: PublicPerson; lead?: boolean }) {
  return (
    <li className="text-sm">
      <span className={lead ? "font-semibold" : undefined}>{person.name}</span>
      {lead && <span className="ml-1.5 text-xs text-muted-foreground">shunin</span>}
      <span className="block text-xs text-muted-foreground">
        {[person.rank, person.dojoAbbrev].filter(Boolean).join(" · ")}
      </span>
    </li>
  );
}
