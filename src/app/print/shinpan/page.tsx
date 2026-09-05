import { BRAND } from "@/lib/branding";
import { getTournamentYear } from "@/lib/config";
import { requireAdmin } from "@/lib/roles";
import { printRankLabel } from "@/lib/ranks";
import { shinpanName, sortShinpan, SHINPAN_ROLE_LABEL } from "@/lib/shinpan";
import type { Shinpan } from "@/types";
import { getShinpan } from "@/lib/shinpan-admin";
import { getSettings } from "@/lib/tournament";
import type { CourtId } from "@/types";
import { PrintButton } from "../print-chrome";

export const metadata = { title: "Shinpan — print" };
export const dynamic = "force-dynamic";

export default async function PrintShinpanPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [shinpan, settings] = await Promise.all([getShinpan(year), getSettings(year)]);
  const courts = settings?.courts ?? (["A", "B", "C", "D"] as CourtId[]);

  const cho = shinpan.find((s) => s.role === "shinpan-cho");
  const unplaced = sortShinpan(shinpan.filter((s) => !s.court));

  return (
    <main className="mx-auto max-w-[8in] p-6">
      <div className="no-print mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {shinpan.length} on the list, {shinpan.filter((s) => s.court).length} assigned
        </p>
        <PrintButton label="Print shinpan" />
      </div>

      <div className="print-sheet rounded-lg border bg-white p-8 text-black shadow-sm">
        <h1 className="mb-1 text-center text-xl font-bold">Shinpan</h1>
        <p className="mb-6 text-center text-sm">{year} {BRAND.longName}</p>

        {cho && (
          <p className="mb-5 text-center text-sm">
            <span className="font-bold">Shinpan-cho:</span> {shinpanName(cho)}
            {printRankLabel(cho.rank) && `, ${printRankLabel(cho.rank)}`}
          </p>
        )}

        <div className="columns-3 gap-6">
          {courts.map((court) => {
            const on = sortShinpan(shinpan.filter((s) => s.court === court));
            const shunin = on.find((s) => s.role === "shinpan-shunin");
            const rest = on.filter((s) => s !== shunin);
            return (
              <section key={court} className="mb-4 break-inside-avoid">
                <h2 className="mb-1 border-b border-black pb-0.5 text-sm font-bold">
                  Court {court}
                </h2>
                {on.length === 0 ? (
                  <p className="text-xs italic">Not assigned</p>
                ) : (
                  /*
                    Columns, like the participants sheet: given name, surname,
                    rank. A run of "Firstname Lastname, Kyoshi 7 Dan" on one
                    line is read by finding the comma every time — in columns
                    the eye goes straight down the surnames, which is how
                    somebody is looked up on a wall sheet.
                  */
                  <table className="w-full text-[10px] leading-tight">
                    <tbody>
                      {shunin && <RefereeRow referee={shunin} shunin />}
                      {rest.map((referee) => (
                        <RefereeRow key={referee.id} referee={referee} />
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            );
          })}
        </div>

        {unplaced.length > 0 && (
          <section className="print-keep mt-5">
            <h2 className="mb-1 border-b border-black pb-0.5 text-sm font-bold">
              Not yet assigned
            </h2>
            <p className="text-xs">
              {unplaced
                .map((s) => `${shinpanName(s)}${printRankLabel(s.rank) ? `, ${printRankLabel(s.rank)}` : ""}`)
                .join(" · ")}
            </p>
          </section>
        )}
      </div>
    </main>
  );
}

/**
 * One referee, in the sheet's three columns.
 *
 * The shunin is bold and sits at the top of their court, as they did when this
 * was a list; a role that is neither plain shinpan nor the shunin is named
 * after the surname, because it is rare enough to be worth a word and there is
 * no fourth column to give it.
 */
function RefereeRow({ referee, shunin }: { referee: Shinpan; shunin?: boolean }) {
  return (
    <tr className={shunin ? "align-top font-bold" : "align-top"}>
      <td className="py-px pr-1 whitespace-nowrap">{referee.firstName}</td>
      <td className="py-px pr-2 whitespace-nowrap">
        {referee.lastName}
        {!shunin && referee.role !== "shinpan" && (
          <span className="font-normal"> — {SHINPAN_ROLE_LABEL[referee.role]}</span>
        )}
      </td>
      <td className="py-px whitespace-nowrap">{printRankLabel(referee.rank)}</td>
    </tr>
  );
}
