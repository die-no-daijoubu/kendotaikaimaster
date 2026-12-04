import Link from "next/link";

import { LABELS } from "@/lib/branding";
import { getBracketOverview } from "@/lib/brackets-admin";
import { getTournamentYear } from "@/lib/config";
import { requireAdmin } from "@/lib/roles";
import { getMealSummary } from "@/lib/meals-admin";
import { getShinpan } from "@/lib/shinpan-admin";
import { shinsaOffer } from "@/lib/shinsa";
import { getAllDivisions, getSettings } from "@/lib/tournament";
import { tournamentRef } from "@/lib/config";

export const metadata = { title: "Print exports" };
export const dynamic = "force-dynamic";

async function countRegistrations(year: string): Promise<number> {
  try {
    const snap = await tournamentRef(year).collection("registrations").count().get();
    return snap.data().count;
  } catch {
    return 0;
  }
}

/**
 * How many are sitting the exam.
 *
 * A field filter rather than a count over everything: Firestore has no "count
 * where this map field exists", and `shinsa.testingFor` being greater than the
 * empty string is the ordering trick that means "present". The sheet itself
 * re-reads and re-filters, so this is only the number on the card.
 */
async function countCandidates(year: string): Promise<number> {
  try {
    const snap = await tournamentRef(year)
      .collection("registrations")
      .where("shinsa.testingFor", ">", "")
      .count()
      .get();
    return snap.data().count;
  } catch {
    return 0;
  }
}

export default async function PrintIndexPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [divisions, shinpan, overview, participants, meals, settings, candidates] =
    await Promise.all([
      getAllDivisions(year),
      getShinpan(year),
      getBracketOverview(year),
      countRegistrations(year),
      getMealSummary(year),
      getSettings(year),
      countCandidates(year),
    ]);

  // The sheet is offered only where there is an exam to sit. An event with no
  // shinsa is not missing a print export; it simply does not have one.
  const offersShinsa = Boolean(settings && shinsaOffer(settings));

  const drawn = overview.filter((s) => s.matchCount > 0).length;

  const sheets = [
    {
      href: "/print/participants",
      title: "Participants by dojo",
      detail: `${participants} registration${participants === 1 ? "" : "s"} across every dojo, with rank and divisions.`,
      ready: participants > 0,
    },
    {
      href: "/print/shinpan",
      title: "Shinpan by court",
      detail: `${shinpan.length} on the list, grouped by the court they are assigned to.`,
      ready: shinpan.length > 0,
    },
    {
      href: "/print/meals",
      title: "Meals by dojo",
      detail: meals
        ? `${meals.portionCount} portions, one sheet per day — the sensei table first, then every dojo with who ordered what.`
        : "Nothing has been ordered yet.",
      ready: Boolean(meals && meals.portionCount > 0),
    },
    {
      href: "/print/schedule",
      title: "Schedule",
      detail: `Which divisions run on which court, with shiai times. ${divisions.filter((d) => d.status === "active").length} active divisions.`,
      ready: divisions.length > 0,
    },
    ...(offersShinsa
      ? [
          {
            href: "/print/shinsa",
            title: `${LABELS.Shinsa} candidates`,
            detail: `${candidates} entered, grouped by the grade being tested for, with what the examiners need to fill in a certificate.`,
            ready: candidates > 0,
          },
        ]
      : []),
    {
      href: "/print/brackets",
      title: "Brackets",
      detail:
        drawn === 0
          ? "No brackets have been drawn yet."
          : `${drawn} drawn division${drawn === 1 ? "" : "s"}, one sheet each, in the program's layout.`,
      ready: drawn > 0,
    },
    {
      href: "/print/find-your-match",
      title: "Find your match sign",
      detail: settings?.published?.brackets
        ? "A \"Scan here\" page for the hall: a QR code to this tournament's Find your match, with the address under it."
        : "A \"Scan here\" page for the hall, with a QR code to Find your match. It can be printed now; the page it opens answers once brackets are public.",
      ready: true,
    },
  ];

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Print exports</h1>
        <p className="text-sm text-muted-foreground">
          Letter-size pages for the {year} program. Print to PDF and paste into Canva — these are
          plain black on white so a photocopier reproduces them faithfully.
        </p>
      </header>

      <div className="space-y-2">
        {sheets.map((sheet) => (
          <Link
            key={sheet.href}
            href={sheet.href}
            className="block rounded-lg border p-4 transition-colors hover:bg-muted/50"
          >
            <p className="font-medium">{sheet.title}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{sheet.detail}</p>
            {!sheet.ready && (
              <p className="mt-1 text-xs text-muted-foreground">
                Nothing to print yet — the sheet will render empty.
              </p>
            )}
          </Link>
        ))}
      </div>
    </main>
  );
}
