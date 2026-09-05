"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import type { RepDojo } from "@/lib/dojo-access";

import { chooseDojoAction } from "./actions";

/**
 * For somebody listed as a contact on more than one dojo.
 *
 * Rare but real — a regional lead on their own club and on the one they
 * founded — and it is the reason the session carries a *choice* at all. The
 * choice is a preference: it is stored in a cookie the visitor controls, and
 * every read resolves it against the dojos their verified address actually
 * grants (`chooseDojo` in `lib/dojo-access.ts`). Editing it selects nothing.
 */
export function DojoSwitcher({ dojos, currentId }: { dojos: RepDojo[]; currentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  async function change(dojoId: string) {
    setBusy(true);
    const result = await chooseDojoAction(dojoId);
    setBusy(false);
    if (result.ok) router.refresh();
    else toast.error(result.error);
  }

  return (
    <label className="mt-3 flex items-center gap-2 text-xs text-white/70">
      You are a contact for {dojos.length} dojos
      <select
        value={currentId}
        disabled={busy}
        onChange={(e) => void change(e.target.value)}
        aria-label="Which dojo's roster to show"
        className="h-8 rounded-md border border-white/30 bg-transparent px-2 text-xs text-white disabled:opacity-60"
      >
        {dojos.map((dojo) => (
          // `text-foreground` on the options: a native dropdown renders its list
          // on the operating system's own surface, not on the dark header.
          <option key={dojo.dojoId} value={dojo.dojoId} className="text-foreground">
            {dojo.dojoName}
          </option>
        ))}
      </select>
    </label>
  );
}
