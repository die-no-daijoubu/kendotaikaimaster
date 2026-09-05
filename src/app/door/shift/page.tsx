import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { getCheckInOverview } from "@/lib/check-in-admin";
import { getTournamentYear } from "@/lib/config";
import { getDoorPassSession } from "@/lib/door-session";
import { passOpens } from "@/lib/door-token";

export const metadata = { title: "Check-in" };
export const dynamic = "force-dynamic";

/**
 * The doors this pass opens.
 *
 * Only those, and the pass is re-read from Firestore on every request, so
 * revoking one takes a volunteer back to `/door` on their next tap rather than
 * whenever a cookie happens to expire.
 *
 * A pass that opens exactly one door still gets this page rather than a
 * redirect. Volunteers hand phones to each other, and a screen that says which
 * shift the phone is signed in as — with a way back to it — is worth the extra
 * tap the first time.
 */
export default async function DoorShiftPage() {
  const year = await getTournamentYear();
  const pass = await getDoorPassSession(year);
  if (!pass) redirect("/door?pass=invalid");

  const overview = await getCheckInOverview(year);
  const summaries = (overview?.summaries ?? []).filter(
    (summary) => summary.checkpoint.enabled && passOpens(pass, summary.checkpoint.id)
  );

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold tracking-tight">{pass.label}</h1>
        <p className="text-sm text-muted-foreground">
          {summaries.length === 1 ? "One door" : `${summaries.length} doors`} · this pass stops
          working {new Date(pass.expiresAt).toLocaleString()}
        </p>
      </header>

      {summaries.length === 0 && (
        <p className="text-sm text-muted-foreground">
          None of the doors this pass covers is being run. Ask an organizer.
        </p>
      )}

      <ul className="space-y-2">
        {summaries.map((summary) => (
          <li key={summary.checkpoint.id}>
            <Link
              href={`/door/shift/${encodeURIComponent(summary.checkpoint.id)}`}
              className="flex min-h-16 items-center gap-3 rounded-lg border p-3 hover:bg-accent"
            >
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-2 font-medium">
                  {summary.checkpoint.label}
                  <Badge variant="secondary" className="text-[10px]">
                    {summary.checkpoint.mode === "dojo" ? "By dojo" : "One at a time"}
                  </Badge>
                </p>
                <p className="text-xs text-muted-foreground">{summary.checkpoint.dayLabel}</p>
              </div>
              <p className="shrink-0 tabular-nums">
                <span className="text-lg font-semibold">{summary.arrived}</span>
                <span className="text-sm text-muted-foreground"> / {summary.expected}</span>
              </p>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
