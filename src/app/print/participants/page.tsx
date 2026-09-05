import { BRAND } from "@/lib/branding";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import { requireAdmin } from "@/lib/roles";
import { printRankLabel, titleValue } from "@/lib/ranks";
import { LIVE_REGISTRATION_STATUSES } from "@/lib/tournament";
import { RANK_VALUE, type Registration } from "@/types";
import { PrintButton } from "../print-chrome";

export const metadata = { title: "Participants — print" };
export const dynamic = "force-dynamic";

/**
 * Participants by dojo, as the program prints them.
 *
 * Name and rank — and nothing else. No divisions, no email, no phone, no
 * address, no guardian. This sheet gets photocopied, left on a table and
 * taken home by whoever picks it up, and every one of those fields is in the
 * database for a reason that is not this one.
 */
export default async function PrintParticipantsPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  const dojos = await getDojos(year);

  let registrations: Registration[] = [];
  try {
    const snap = await tournamentRef(year).collection("registrations").get();
    registrations = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Registration)
      .filter((r) => LIVE_REGISTRATION_STATUSES.includes(r.status));
  } catch {
    registrations = [];
  }

  const byDojo = new Map<string, Registration[]>();
  for (const registration of registrations) {
    const list = byDojo.get(registration.dojoId) ?? [];
    list.push(registration);
    byDojo.set(registration.dojoId, list);
  }

  const groups = dojos
    .map((dojo) => ({
      dojo,
      // Grade, then the shogo title, then surname — the same order the
      // shinpan sheet reads in, so a Renshi 6 Dan is above a 6 Dan on both.
      people: (byDojo.get(dojo.id) ?? []).sort(
        (a, b) =>
          (RANK_VALUE[b.rank.grade] ?? 0) - (RANK_VALUE[a.rank.grade] ?? 0) ||
          titleValue(b.rank) - titleValue(a.rank) ||
          a.lastName.localeCompare(b.lastName)
      ),
    }))
    .filter((group) => group.people.length > 0);

  return (
    <main className="mx-auto max-w-[8in] p-6">
      <div className="no-print mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {registrations.length} participant{registrations.length === 1 ? "" : "s"} across{" "}
          {groups.length} dojo{groups.length === 1 ? "" : "s"}
        </p>
        <PrintButton label="Print participants" />
      </div>

      <div className="print-sheet rounded-lg border bg-white p-8 text-black shadow-sm">
        <h1 className="mb-1 text-center text-xl font-bold">Participants</h1>
        <p className="mb-4 text-center text-sm">{year} {BRAND.longName}</p>

        {groups.length === 0 ? (
          <p className="text-center text-sm">Nobody has registered yet.</p>
        ) : (
          <div className="columns-3 gap-6">
            {groups.map(({ dojo, people }) => (
              <section key={dojo.id} className="mb-3 break-inside-avoid">
                <h2 className="mb-0.5 border-b border-black pb-0.5 text-[11px] font-bold">
                  {dojo.name} ({dojo.abbrev})
                </h2>
                <table className="w-full text-[10px] leading-tight">
                  <tbody>
                    {people.map((person) => (
                      <tr key={person.id} className="align-top">
                        <td className="py-px pr-1 whitespace-nowrap">{person.firstName}</td>
                        <td className="py-px pr-2 whitespace-nowrap">{person.lastName}</td>
                        <td className="py-px whitespace-nowrap">{printRankLabel(person.rank)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
