import { recordAudit } from "@/lib/audit";
import { getTournamentYear, tournamentRef } from "@/lib/config";
import { getDojos } from "@/lib/dojos";
import { getRegistration } from "@/lib/registration";
import { guardResponse, requireAdmin } from "@/lib/roles";
import {
  buildSubjectAccessReport,
  renderSubjectAccessReport,
} from "@/lib/subject-access";
import { getAllDivisions } from "@/lib/tournament";
import type { AuditLogEntry, Cart, MailLogEntry } from "@/types";

/**
 * Everything held about one person, as a file to hand them.
 *
 * The counterpart to `/admin/registrations/export`: that one is many people and
 * the columns a desk needs, this is one person and every field, plus the two
 * things a working file never carries — who else received their data, and what
 * this report cannot see. `lib/subject-access.ts` decides all of that; this
 * route only loads the documents and writes the audit entry.
 *
 * **Reading somebody's complete record is itself an event worth logging.** It
 * is the most concentrated view of a person this system can produce, and an
 * organizer asking for it should leave the same trace as an organizer editing
 * them. The entry names the registration and never the person, for the same
 * reason the redaction entry does.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ registrationId: string }> }
) {
  const guard = await requireAdmin();
  if (!guard.ok) return guardResponse(guard);

  const { registrationId } = await params;
  const year = await getTournamentYear();

  const found = await getRegistration(year, registrationId);
  if (!found) return new Response("Not found", { status: 404 });

  const root = tournamentRef(year);
  const address = (found.email ?? "").trim().toLowerCase();

  const [divisions, dojos, cartSnap, auditSnap, mailSnap] = await Promise.all([
    getAllDivisions(year),
    getDojos(year),
    found.cartId ? root.collection("carts").doc(found.cartId).get() : Promise.resolve(null),
    root.collection("audit").where("target", "==", `registrations/${registrationId}`).get(),
    // Matched on the address rather than `relatedDoc`, because a registrant is
    // mailed about their cart and their waiver as well as their entry.
    address
      ? root.collection("mailLog").where("to", "==", found.email).get()
      : Promise.resolve(null),
  ]);

  const carts: Cart[] =
    cartSnap && cartSnap.exists ? [{ id: cartSnap.id, ...cartSnap.data() } as Cart] : [];

  const audit: AuditLogEntry[] = auditSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as AuditLogEntry)
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));

  const mail: MailLogEntry[] = (mailSnap?.docs ?? [])
    .map((d) => ({ id: d.id, ...d.data() }) as MailLogEntry)
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));

  const report = buildSubjectAccessReport({
    registration: found,
    carts,
    audit,
    mail,
    dojoName: dojos.find((d) => d.id === found.dojoId)?.name,
    divisionNames: {
      individual: divisions.find((d) => d.id === found.individualDivisionId)?.name,
      team: divisions.find((d) => d.id === found.teamDivisionId)?.name,
    },
    // Read here rather than in the pure module, and reported as configured
    // rather than as intended: whether a partial address reached a third party
    // depends on what this deployment actually has set.
    geocoder: process.env.GOOGLE_MAPS_API_KEY ? "google" : "fallback",
    generatedAt: new Date().toISOString(),
    generatedBy: guard.session.email,
  });

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "registration.dataExported",
    target: `registrations/${registrationId}`,
    note: "Full personal-data report produced for a subject-access request.",
  });

  return new Response(renderSubjectAccessReport(report), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="personal-data-${registrationId}.txt"`,
    },
  });
}
