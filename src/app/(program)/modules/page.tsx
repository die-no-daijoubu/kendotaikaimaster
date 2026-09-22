import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PageHeading, SectionHeading } from "../program-chrome";
import { ModulesForm } from "./modules-form";

export const metadata = {
  title: "Modules",
  description: "The pieces of this app, usable on their own. Draw a whole tournament from one spreadsheet, with no account and no database.",
};

const REPO = "https://github.com/die-no-daijoubu/kendotaikaimaster";

/**
 * The modules demo: one piece of the app, working on its own.
 *
 * Reachable by URL and absent from the menus on purpose. The public program
 * is the event's; this page is the software's, and a competitor looking up
 * their court has no use for it. `lib/program-nav.ts` is untouched.
 *
 * Nothing here reads the tournament. The form hands a workbook to a Server
 * Function that draws it in memory and hands it back, which is the whole
 * point being demonstrated: the draw does not need the database the rest of
 * this site runs on.
 */
export default function ModulesPage() {
  return (
    <div className="space-y-10">
      <PageHeading
        title="Modules"
        lead="The pieces of this app, usable on their own. The first: the draw, from a spreadsheet you already have."
      />

      <section className="space-y-4">
        <SectionHeading>Your workbook is the database</SectionHeading>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            Most tournaments run on a spreadsheet: a sheet of who entered, a sheet of divisions, a column
            for who has paid. This takes that workbook and gives it back with the draw in it — every
            division&rsquo;s bracket line by line, every match by court in calling order with a Winner
            column to fill in, and a Problems sheet for anything it could not read.
          </p>
          <p>
            It is the same draw the organizer app makes, checked against a real program, and it is
            deterministic: the same entrants produce the same brackets every time, so fixing one name and
            drawing again does not reshuffle the tournament. A draw already made on paper can be typed in
            as split letters and line numbers, and it is honoured line for line.
          </p>
          <p>
            No account, no database, nothing kept. The file is read in memory to make the draw and is not
            stored; nothing from it reaches this event or anybody else.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/modules/template" className={cn(buttonVariants({ variant: "outline" }))}>
            Download the template
          </a>
          <a href="/modules/template?sample=1" className={cn(buttonVariants({ variant: "outline" }))}>
            Download a filled sample
          </a>
        </div>
        <p className="text-xs text-muted-foreground">
          Four sheets: Event, Divisions, Entrants, Teams. The instructions are inside the file on lines
          starting with #, which are skipped. Google Sheets opens and saves it; download it as Microsoft
          Excel to bring it back here.
        </p>
      </section>

      <section className="space-y-4">
        <SectionHeading>Draw it</SectionHeading>
        <ModulesForm />
      </section>

      <section className="space-y-4">
        <SectionHeading>What it does not do</SectionHeading>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            Money, beyond the paid mark you keep yourself. Waivers. Live scoring across courts. The
            schedule across a day. Those need a record that several people write to at once, and they
            stay in the app with its database, audit log and sign-in. Results go on the Matches sheet the
            way they always have: with a pen.
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <SectionHeading>For developers</SectionHeading>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            The whole engine is pure TypeScript with no server behind it, in two front doors in the
            repository: the tournament-day engine (the draw, scoring, standings, the schedule, the
            printed name) and the entry engine (eligibility, pricing, what a complete entry is). A check in
            the repository walks every import from those two files and fails if any of it ever needs a
            server. The command that does what this page does runs from a clone with no configuration:
          </p>
          <pre className="overflow-x-auto rounded-md border border-rule bg-band-quiet p-3 text-xs text-foreground">
            {`npm run workbook -- sample try-it.xlsx\nnpm run workbook -- draw try-it.xlsx`}
          </pre>
          <p>
            <a href={REPO} className="underline underline-offset-4">
              The repository
            </a>{" "}
            is Apache-2.0.
          </p>
        </div>
      </section>
    </div>
  );
}
