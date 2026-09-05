import type { NextRequest } from "next/server";

import { toCsv } from "@/lib/csv";
import { getTournamentYear } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import { recordAudit } from "@/lib/audit";
import { getAllRegistrations } from "@/lib/registration";
import {
  EXPORT_HEADER,
  registrationExportRow,
  registrationFilterRow,
  type ExportLabels,
} from "@/lib/registrations-export";
import { matchesRegistrationFilter, parseRegistrationFilterParams } from "@/lib/registrations-filter";
import { guardResponse, requireAdmin } from "@/lib/roles";
import { getAllDivisions, getPricing, getSettings } from "@/lib/tournament";

/**
 * Every registration, one row per person — the mail-merge and Excel-slicing
 * export.
 *
 * A different audience than `/print/participants`, which deliberately omits
 * email, phone, address and guardian because it gets photocopied and left on
 * a table. This leaves the server as a file an admin asked for by name, so it
 * carries what that admin needs — and it is why this route requires admin and
 * writes an audit entry rather than being reachable the way the print sheet
 * is.
 *
 * Filtered by the same query string the table's "Export CSV" link builds from
 * its own filter state, through `matchesRegistrationFilter` — the one
 * predicate the screen and this route both call, so they cannot disagree
 * about what "money outstanding" or "flagged" mean.
 */
export async function GET(request: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guardResponse(guard);

  const params = parseRegistrationFilterParams(request.nextUrl.searchParams);
  const year = await getTournamentYear();

  const [{ registrations, carts }, divisions, dojos, settings, pricing] = await Promise.all([
    getAllRegistrations(year),
    getAllDivisions(year),
    getDojos(year),
    getSettings(year),
    getPricing(year),
  ]);

  const labels: ExportLabels = {
    dojos: new Map(dojos.map((d) => [d.id, d])),
    divisions: new Map(divisions.map((d) => [d.id, d])),
    days: new Map((settings?.days ?? []).map((d) => [d.id, d])),
    priceItems: new Map((pricing?.items ?? []).map((i) => [i.id, i])),
  };

  const rows = registrations
    .filter((registration) => matchesRegistrationFilter(registrationFilterRow(registration, carts, labels), params))
    .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`))
    .map((registration) => registrationExportRow(registration, carts, labels));

  const filtered = Boolean(
    params.search || params.status !== "all" || params.dojo || params.division || params.day
  );

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "registrations.exported",
    target: "registrations",
    note: `${rows.length} row(s)${filtered ? ", filtered" : ", full year"} — includes address, phone and guardian details.`,
  });

  const csv = toCsv([...EXPORT_HEADER], rows);
  const filename = `registrations-${year}${filtered ? "-filtered" : ""}.csv`;

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
