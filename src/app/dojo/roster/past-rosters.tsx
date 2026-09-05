import { History } from "lucide-react";

import type { PastRosterYear } from "@/lib/dojo-portal";

/**
 * Who this dojo entered in previous years.
 *
 * It used to list who *placed*, which is a different question and one
 * `/archive/[year]` already answers. The organizer: *"past years is supposed to
 * show them the previous year's roster in a compressed table … it's not about
 * who placed last year."* What a rep wants from a past year is who came, so
 * they can see who has not come back.
 *
 * **Compressed on purpose.** Four columns and no controls: this is a reference,
 * not a working screen, and it is read beside the live roster rather than
 * instead of it. Nothing here sorts or filters, because nothing here can be
 * acted on.
 *
 * Read-only by construction, matching the security note atop `dojo-portal.ts`:
 * it reads this dojo's own registrations by the id the session resolved, never
 * one a caller supplied.
 */
export function PastRosters({ years }: { years: PastRosterYear[] }) {
  if (years.length === 0) {
    return (
      <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">
        {/*
          Blank is the right answer for an imported year, and it is worth saying why rather
          than leaving a rep to wonder. That year's *results* were imported off a
          printed sheet; nobody's entry was, so there is no roster to show.
        */}
        No past rosters are on file for your dojo. Once a year has been run through this app, who
        you entered will show up here.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {years.map((y) => (
        <div key={y.year} className="rounded-lg border">
          <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2">
            <History className="size-4 text-muted-foreground" aria-hidden />
            <h2 className="text-sm font-medium">{y.year}</h2>
            <span className="text-xs text-muted-foreground">
              {y.people.length} {y.people.length === 1 ? "person" : "people"}
            </span>
          </div>

          <table className="w-full table-fixed text-sm">
            <thead className="border-b text-xs text-muted-foreground">
              <tr>
                <th className="w-[38%] px-3 py-2 text-left font-medium">Name</th>
                <th className="w-[16%] px-3 py-2 text-left font-medium">Rank</th>
                <th className="w-[30%] px-3 py-2 text-left font-medium">Division</th>
                <th className="w-[16%] px-3 py-2 text-left font-medium">Team</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {y.people.map((person, i) => (
                <tr key={`${person.name}-${i}`}>
                  <td className="px-3 py-1.5">
                    <span className="block truncate font-medium">{person.name}</span>
                  </td>
                  <td className="px-3 py-1.5">
                    <span className="block truncate">{person.rank}</span>
                  </td>
                  <td className="px-3 py-1.5 text-xs">
                    <span className="block truncate">{person.division || "—"}</span>
                  </td>
                  <td className="px-3 py-1.5 text-xs">
                    <span className="block truncate">{person.teamDivision ? "Yes" : "—"}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
