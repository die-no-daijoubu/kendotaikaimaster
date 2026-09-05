import { BRAND, LABELS } from "@/lib/branding";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { formatLong } from "@/lib/dates";
import { getDojos } from "@/lib/dojos";
import { printRankLabel } from "@/lib/ranks";
import { requireAdmin } from "@/lib/roles";
import { ageOn, checkShinsaEligibility, shinsaOffer } from "@/lib/shinsa";
import { getSettings, LIVE_REGISTRATION_STATUSES } from "@/lib/tournament";
import { RANK_LABEL, RANK_VALUE, type Registration } from "@/types";

import { PrintButton } from "../print-chrome";

export const metadata = { title: "Shinsa — print" };
export const dynamic = "force-dynamic";

/**
 * The panel's list: who is testing, for what, and on what evidence.
 *
 * **A candidate list, not a grading record.** Nothing here has a column for
 * pass or fail. That boundary is decision 1 in `docs/DESIGN-SHINSA.md` and it
 * is not squeamishness: a grading record is the basis of somebody's rank, it is
 * corrected by examiners rather than by an organizer, and the federation
 * already runs that system. This sheet exists so the panel knows who is in
 * front of them.
 *
 * It prints more about a person than any other sheet in the app — full legal
 * name, date of birth, federation id — and that is the reason it is behind
 * `requireAdmin` and is not linked from anywhere public. Those fields are on it
 * because the examiners need them to fill in a certificate, which is the one
 * use that justifies collecting them at all.
 *
 * Grouped by the grade being tested for, because that is how the exam runs: one
 * panel takes the 1 Dan candidates through, then the next grade. Within a
 * grade, by surname, which is how a name is looked up on a wall sheet.
 */
export default async function PrintShinsaPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const [settings, dojos] = await Promise.all([getSettings(year), getDojos(year)]);
  const offer = settings ? shinsaOffer(settings) : undefined;

  if (!offer) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">
          This event has no {LABELS.shinsa}. Add one on Configuration — a day whose kind is the
          examination, or a day with one running alongside — and set the grades it examines.
        </p>
      </main>
    );
  }

  let registrations: Registration[] = [];
  try {
    const snap = await tournamentRef(year).collection("registrations").get();
    registrations = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Registration)
      .filter((r) => LIVE_REGISTRATION_STATUSES.includes(r.status));
  } catch {
    registrations = [];
  }

  const candidates = registrations
    .filter((r) => r.shinsa)
    .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));

  const dojoName = (id: string) => dojos.find((d) => d.id === id)?.abbrev ?? "";

  // The grades that actually have somebody sitting for them, hardest last —
  // an empty section for every grade the event *could* examine is a sheet of
  // headings nobody reads.
  const grades = [...new Set(candidates.map((c) => c.shinsa!.testingFor))].sort(
    (a, b) => RANK_VALUE[a] - RANK_VALUE[b]
  );

  return (
    <main className="mx-auto max-w-[8in] p-6">
      <div className="no-print mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {candidates.length} candidate{candidates.length === 1 ? "" : "s"} across {grades.length}{" "}
          grade{grades.length === 1 ? "" : "s"}
        </p>
        <PrintButton label={`Print ${LABELS.shinsa}`} />
      </div>

      <div className="print-sheet rounded-lg border bg-white p-8 text-black shadow-sm">
        <h1 className="mb-1 text-center text-xl font-bold">{LABELS.Shinsa}</h1>
        <p className="mb-1 text-center text-sm">
          {year} {BRAND.longName}
        </p>
        <p className="mb-6 text-center text-sm">
          {offer.day.label.split("—")[0].trim()}, {formatLong(offer.day.date)}
        </p>

        {candidates.length === 0 ? (
          <p className="text-center text-sm italic">Nobody has entered yet.</p>
        ) : (
          grades.map((grade) => {
            const forGrade = candidates.filter((c) => c.shinsa!.testingFor === grade);
            return (
              <section key={grade} className="mb-6 break-inside-avoid">
                <h2 className="mb-1 border-b border-black pb-0.5 text-sm font-bold">
                  {RANK_LABEL[grade]} — {forGrade.length}
                </h2>
                <table className="w-full text-[10px] leading-tight">
                  <thead>
                    <tr className="text-left">
                      <th className="py-0.5 pr-2 font-semibold">Name</th>
                      <th className="py-0.5 pr-2 font-semibold">Dojo</th>
                      <th className="py-0.5 pr-2 font-semibold">Born</th>
                      <th className="py-0.5 pr-2 font-semibold">Holds</th>
                      <th className="py-0.5 pr-2 font-semibold">Granted</th>
                      <th className="py-0.5 font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forGrade.map((person) => (
                      <CandidateRow
                        key={person.id}
                        person={person}
                        dojo={dojoName(person.dojoId)}
                        offer={offer}
                      />
                    ))}
                  </tbody>
                </table>
              </section>
            );
          })
        )}
      </div>
    </main>
  );
}

function CandidateRow({
  person,
  dojo,
  offer,
}: {
  person: Registration;
  dojo: string;
  offer: NonNullable<ReturnType<typeof shinsaOffer>>;
}) {
  const entry = person.shinsa!;

  /**
   * The notes column, which is the whole reason this is not a spreadsheet
   * export.
   *
   * Three things a panel wants to see beside a name and cannot work out from
   * one: that this is a kata retest, that the candidate is not a member of the
   * hosting federation, and — the one that matters — that they are here on
   * somebody's exception, with that somebody named. Re-derived from the same
   * function that admitted them rather than from a stored sentence, so a sheet
   * printed after the rules were edited says what the rules say now.
   */
  const verdict = checkShinsaEligibility(
    {
      currentRank: person.rank.grade,
      rankDate: entry.rankDate,
      testingFor: entry.testingFor,
      ...(person.dateOfBirth ? { dateOfBirth: person.dateOfBirth } : {}),
      ...(entry.exception ? { exceptionGrantedBy: entry.exception.grantedBy } : {}),
    },
    offer.rules,
    offer.day.date
  );

  const notes = [
    entry.kataOnly ? "Kata only" : "",
    entry.federationMember ? "" : "Non-member",
    /*
     * Who excepted it, which body they grade under, and — the part that
     * matters on a sheet handed to examiners — whether anybody has checked.
     *
     * A candidate's own claim and an organizer's decision are different facts
     * and used to print identically. "Claimed" is the whole difference; a panel
     * reading this needs to know which of the two they are looking at before
     * they let somebody sit.
     */
    entry.exception
      ? `${entry.exception.selfDeclared ? "Exception claimed" : "Exception"}: ` +
        `${entry.exception.grantedBy}` +
        `${entry.exception.federation ? ` (${entry.exception.federation})` : ""}`
      : "",
    // Only when it is still true. A candidate whose rank date was corrected
    // after the entry was taken is no longer short, and printing that they are
    // would put a doubt on the sheet that the data does not support.
    verdict.state === "within-grace" ? `${verdict.shortByDays}d short` : "",
    entry.federationId ? `ID ${entry.federationId}` : "",
  ].filter(Boolean);

  const age = ageOn(person.dateOfBirth, offer.day.date);

  return (
    <tr className="border-b border-neutral-200 align-top">
      <td className="py-0.5 pr-2">
        {person.lastName}, {person.firstName}
      </td>
      <td className="py-0.5 pr-2">{dojo}</td>
      <td className="py-0.5 pr-2 whitespace-nowrap">
        {person.dateOfBirth ?? "—"}
        {age != null ? ` (${age})` : ""}
      </td>
      <td className="py-0.5 pr-2 whitespace-nowrap">{printRankLabel(person.rank)}</td>
      <td className="py-0.5 pr-2 whitespace-nowrap">
        {/* A first-grading candidate holds nothing, so there is no date and no
            place. An em dash rather than a blank cell, which on a printed sheet
            reads as a column that failed to fill. */}
        {entry.rankDate ?? "—"}
        {entry.rankLocation ? `, ${entry.rankLocation}` : ""}
      </td>
      <td className="py-0.5">{notes.join(" · ")}</td>
    </tr>
  );
}
