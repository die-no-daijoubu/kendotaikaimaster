import Link from "next/link";
import { redirect } from "next/navigation";

import { getLiveTournamentYear, getTournamentYear } from "@/lib/config";
import { isRehearsalYear } from "@/lib/rehearsal";
import { requireAdmin } from "@/lib/roles";
import { RehearsalBar } from "../admin/rehearsal-bar";

/**
 * Print shell.
 *
 * These pages exist to be pasted into the Canva program, so the screen version
 * is scaffolding and the paper version is the product. Everything that is only
 * useful on screen carries `no-print`, and the sheets themselves are plain
 * black on white — the court colours are the one thing that reads beautifully
 * on a monitor and costs a fortune on a copier.
 *
 * Admin only. The participants sheet lists everybody's name and dojo, and while
 * that is the same information the public page carries, a printable roster of
 * every minor at the tournament is not something to hand to a viewer account.
 */
export default async function PrintLayout({ children }: { children: React.ReactNode }) {
  const guard = await requireAdmin();

  if (!guard.ok) {
    if (guard.status === 401) redirect("/login?from=/print");
    return (
      <main className="flex min-h-svh items-center justify-center p-6">
        <div className="max-w-md space-y-2 text-center">
          <h1 className="text-lg font-semibold">Not authorized</h1>
          <p className="text-sm text-muted-foreground">{guard.error}</p>
        </div>
      </main>
    );
  }

  const year = await getTournamentYear();
  const liveYear = isRehearsalYear(year) ? await getLiveTournamentYear() : null;

  return (
    <>
      <style>{PRINT_CSS}</style>
      <div className="min-h-svh bg-muted/30 print:bg-white">
        {/*
          Screen only, and that is a limitation rather than a preference.

          A printed sheet is the one artefact that leaves the screen and ends
          up on a table, so a bracket sheet from the rehearsal year is exactly
          what somebody could mistake for a real one. But these routes emit
          many pages — `.print-sheet` breaks after each — and a bar in the flow
          prints on page one only. Repeating it per page needs `position:
          fixed`, whose print behaviour differs by browser and has not been
          measured here, and a marker that is *sometimes* on the sheet is worse
          than one that is reliably on the screen you printed from.

          What a sheet does carry is its own heading — "2099 Championship" on participants, schedule and shinpan. The brackets and
          meals sheets carry no year at all, which is a gap in those sheets
          rather than in this feature, and is written down with the rehearsal
          rather than fixed here — changing what the real program prints is not
          this change's to make.
        */}
        <div className="no-print">{liveYear && <RehearsalBar liveYear={liveYear} />}</div>
        <header className="no-print flex h-12 items-center gap-4 border-b bg-background px-4">
          <Link href="/print" className="text-sm font-semibold tracking-tight">
            Print exports
          </Link>
          <Link href="/admin" className="text-xs text-muted-foreground hover:underline">
            Back to the app
          </Link>
        </header>
        {children}
      </div>
    </>
  );
}

/**
 * Letter, half-inch margins.
 *
 * `-webkit-print-color-adjust` is deliberately *not* set. Letting the browser
 * drop background fills is what turns a screen design into something a school
 * photocopier can reproduce, and every one of these sheets is designed to read
 * correctly with no fills at all.
 */
const PRINT_CSS = `
@page { size: letter; margin: 0.5in; }

@media print {
  .no-print { display: none !important; }

  .print-sheet {
    break-after: page;
    box-shadow: none !important;
    border: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    width: auto !important;
    max-width: none !important;
  }
  .print-sheet:last-child { break-after: auto; }
  /*
    A sheet that does not demand its own page.
    The program puts Men's Kyu and Men's 1–2 Dan on one page and the app was
    spending a sheet of paper on each — so a division that fits beside the one
    before it prints beside it, and only refuses to be split down the middle.
  */
  .print-flow { break-after: auto; break-inside: avoid; }
  /* And its opposite, for a sheet that has to start a page: a team division's
     score tables, which a court table carries away on their own. */
  .print-page-before { break-before: page; }
  /* A division's table split across a page boundary is unreadable at a court
     table, and these are small enough that keeping them whole always fits. */
  .print-keep { break-inside: avoid; }
  thead { display: table-header-group; }
  a { text-decoration: none; color: inherit; }
}
`;
