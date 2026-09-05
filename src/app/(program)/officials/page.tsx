import { getProgramContext, getPublicOfficials } from "@/lib/program";
import { CourtBadge, Empty, PageHeading, SectionHeading } from "../program-chrome";

export const metadata = {
  title: "Officials",
  description: "Guest sensei, the committee, and everyone running the weekend.",
};

export const revalidate = 300;

/**
 * Everyone named in the program who is not competing.
 *
 * No publish switch. This is the tournament's own list of who is running it and
 * who has been invited to teach — the first page of the printed program, and
 * the one page here that is closer to a masthead than to data about
 * competitors. Every entry was typed by an organizer on `/admin/config` for the
 * purpose of being printed.
 *
 * The group headings come from `lib/officials.ts`, which the organizer's editor
 * reads too. Two copies would be a program page and the screen that fills it in
 * disagreeing about what "Leadership" is called.
 */
export default async function PublicOfficialsPage() {
  const context = await getProgramContext();
  const sections = await getPublicOfficials(context);

  return (
    <>
      <PageHeading
        title="Officials"
        lead={`${context.displayYear} — the people teaching, organizing and running the courts.`}
      />

      {sections.length === 0 ? (
        <Empty>The officials for {context.displayYear} have not been listed yet.</Empty>
      ) : (
        <div className="space-y-6">
          {sections.map((section) => (
            <section key={section.group} className="space-y-2">
              <SectionHeading>{section.label}</SectionHeading>
              <ul className="divide-y rounded-lg border bg-card">
                {section.rows.map((official) => (
                  <li
                    key={official.id}
                    className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 p-3 text-sm"
                  >
                    <span className="font-medium">{official.name}</span>
                    {official.detail && (
                      <span className="text-muted-foreground">{official.detail}</span>
                    )}
                    <span className="ml-auto flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{official.role}</span>
                      {official.court && <CourtBadge court={official.court} />}
                    </span>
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
