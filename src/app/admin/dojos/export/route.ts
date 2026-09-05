import { toCsv } from "@/lib/csv";
import { getTournamentYear } from "@/lib/config";
import { getDojosWithCounts } from "@/lib/dojos";
import { recordAudit } from "@/lib/audit";
import { guardResponse, requireAdmin } from "@/lib/roles";
import { absoluteUrl } from "@/lib/urls";

/**
 * A mailing list of registered dojos.
 *
 * "Registered" means what `/admin/dojos` already shows as its entrant count:
 * at least one *live* registration, `getDojosWithCounts`' definition
 * (cancelled and withdrawn excluded), not merely a dojo record that exists.
 * That count and this filter are the same function, so an organizer reading
 * "3 dojos have no entries" on screen and fewer rows here is seeing
 * one fact, not two that happen to agree today.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (!guard.ok) return guardResponse(guard);

  const year = await getTournamentYear();
  const dojos = (await getDojosWithCounts(year)).filter((d) => d.entrantCount > 0);

  const rows = await Promise.all(
    dojos
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(async (dojo) => {
        const contacts = (dojo.contacts ?? [])
          .map((c) => `${c.name} <${c.email}>${c.phone ? ` ${c.phone}` : ""}${c.primary ? " (primary)" : ""}`)
          .join("; ");

        return [
          dojo.name,
          dojo.abbrev,
          contacts,
          dojo.entrantCount,
          dojo.rosterConfirmedAt ? "confirmed" : "not confirmed",
          await absoluteUrl(`/admin/registrations?dojo=${dojo.id}`),
        ];
      })
  );

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "dojos.exported",
    target: "dojos",
    note: `${rows.length} dojo(s) with entries.`,
  });

  const csv = toCsv(
    ["Dojo", "Abbreviation", "Contacts", "Entrants", "Roster", "Participant list"],
    rows
  );

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="dojos-${year}.csv"`,
    },
  });
}
