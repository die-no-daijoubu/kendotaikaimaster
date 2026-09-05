import "server-only";

import { recordAudit } from "@/lib/audit";
import { tournamentRef } from "@/lib/config";
import { issueDoorToken, passIsLive } from "@/lib/door-token";
import { requireAdmin } from "@/lib/roles";
import { doorPassSchema, problems } from "@/lib/schemas";
import { absoluteUrl } from "@/lib/urls";
import type { DoorPass } from "@/types";

/**
 * Issuing and revoking door passes.
 *
 * Admin only, and separate from `check-in-admin.ts` on purpose: working a door
 * is `staff`-or-a-pass, but *handing out* the credential is an organizer's act
 * with the same weight as issuing a dojo's roster link.
 *
 * **Issuing is the only time the link exists.** Only the hash is stored, so
 * there is no "show me that pass again" — the link is returned once, from
 * `issueDoorPass`, and after that the screen can say who holds a pass and when
 * it dies, never what its URL was. That is the same property, and the same
 * revocation model, as `Dojo.repTokenHash`: replacing a pass is issuing a new
 * one, and `revokeDoorPass` is the way to kill one without replacing it.
 */

export type DoorPassResult =
  | { ok: true; pass: DoorPass; url: string }
  | { ok: false; problems: string[] };

export async function listDoorPasses(year: string): Promise<DoorPass[]> {
  const guard = await requireAdmin();
  if (!guard.ok) return [];
  try {
    const snap = await tournamentRef(year).collection("doorPasses").get();
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as DoorPass)
      .sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""));
  } catch {
    return [];
  }
}

/** `"Saturday front desk"` → `"saturday-front-desk-k3x9"`. */
function passId(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  // Suffixed rather than deduplicated: two shifts a season apart can be called
  // the same thing, and a collision would hand the second one the first's hash.
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${slug || "pass"}-${suffix}`;
}

export async function issueDoorPass(year: string, input: unknown): Promise<DoorPassResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const parsed = doorPassSchema.safeParse(input);
  if (!parsed.success) return { ok: false, problems: problems(parsed.error) };

  const { label, checkpointIds, hours } = parsed.data;
  const id = passId(label);
  const { token, hash } = issueDoorToken(id);
  const now = new Date();

  // Without the id: it is the document path, not a field.
  const body: Omit<DoorPass, "id"> = {
    year,
    label,
    checkpointIds,
    tokenHash: hash,
    expiresAt: new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString(),
    issuedAt: now.toISOString(),
    issuedBy: guard.session.email,
  };

  const pass: DoorPass = { id, ...body };

  try {
    await tournamentRef(year).collection("doorPasses").doc(id).create(body);
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }

  await recordAudit(year, {
    actor: guard.session.email,
    actorKind: "staff",
    action: "checkIn.passIssued",
    target: `doorPasses/${id}`,
    note: `${label} — ${checkpointIds.length ? `${checkpointIds.length} door(s)` : "every door"}, expires ${pass.expiresAt}.`,
  });

  return { ok: true, pass, url: await absoluteUrl(`/door/${encodeURIComponent(token)}`) };
}

export async function revokeDoorPass(
  year: string,
  input: unknown
): Promise<{ ok: true } | { ok: false; problems: string[] }> {
  const guard = await requireAdmin();
  if (!guard.ok) return { ok: false, problems: [guard.error] };

  const id = String((input as { passId?: unknown })?.passId ?? "").trim();
  if (!id || id.length > 128) return { ok: false, problems: ["That is not a pass."] };

  try {
    const ref = tournamentRef(year).collection("doorPasses").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return { ok: false, problems: ["That pass no longer exists."] };

    const pass = { id: snap.id, ...snap.data() } as DoorPass;
    if (!passIsLive(pass)) return { ok: true };

    // Revoked, never deleted — the same rule the audit log follows. A pass is
    // written onto every record it made, and deleting it would leave two
    // hundred ticks attributed to a shift nobody can identify.
    await ref.set(
      { revokedAt: new Date().toISOString(), revokedBy: guard.session.email },
      { merge: true }
    );

    await recordAudit(year, {
      actor: guard.session.email,
      actorKind: "staff",
      action: "checkIn.passRevoked",
      target: `doorPasses/${id}`,
      note: pass.label,
    });
  } catch (err) {
    return { ok: false, problems: [err instanceof Error ? err.message : String(err)] };
  }

  return { ok: true };
}
