import Link from "next/link";

import { BRAND } from "@/lib/branding";
import { getTournamentYear } from "@/lib/config";
import { eventYear } from "@/lib/events-store";
import { qrSvg } from "@/lib/qr";
import { requireAdmin } from "@/lib/roles";
import { getSettings } from "@/lib/tournament";
import { absoluteUrl } from "@/lib/urls";

import { PrintButton } from "../print-chrome";

export const metadata = { title: "Find your match sign — print" };
export const dynamic = "force-dynamic";

/**
 * The "Scan here" sign for the hall: one Letter page, a QR code to this
 * tournament's Find your match, taped up by the courts and the entrance.
 *
 * **The address is the app's own**, from `absoluteUrl` — the configured
 * origin, never the request's `Host` — and it is the address the public menu
 * links to.
 *
 * **The address is printed under the code as well**, for a phone whose camera
 * will not read it and for somebody reading the sign from across the hall.
 *
 * **Printable before brackets are public, and says so on screen.** Signs are
 * printed the week before; the page they point to answers "not published"
 * until the brackets switch is on (`/next` is gated by it and nothing else), so
 * the screen says that rather than refusing to make the sign.
 *
 * Black on white and drawn on the server: a phone's camera reads contrast,
 * and a copier keeps it.
 */
export default async function PrintFindYourMatchPage() {
  const guard = await requireAdmin();
  if (!guard.ok) {
    return (
      <main className="p-6">
        <p className="text-sm text-muted-foreground">{guard.error}</p>
      </main>
    );
  }

  const year = await getTournamentYear();
  // The year a reader is shown: the event's own, never its id.
  const [shownYear, settings, url] = await Promise.all([
    eventYear(year),
    getSettings(year),
    absoluteUrl("/next"),
  ]);
  const published = Boolean(settings?.published?.brackets);
  // Drawn here from an address this app made; nothing typed by anyone reaches it.
  const svg = qrSvg(url, { title: "Find your match" });
  // The address as a person types it: no scheme.
  const shownUrl = url.replace(/^https?:\/\//, "");

  return (
    <main className="mx-auto max-w-[8.5in] p-6">
      <div className="no-print mb-4 space-y-2">
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            One page to tape up by the courts and the door. The code opens Find your match for this
            tournament.
          </p>
          <PrintButton label="Print sign" />
        </div>
        {!published && (
          <p className="rounded-md border border-amber-500/50 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            Brackets are not public yet, so anyone who scans this now is told they are not
            published. Find your match opens when brackets are turned on in{" "}
            <Link href="/admin/settings" className="underline">
              Settings
            </Link>
            .
          </p>
        )}
      </div>

      <div
        className="print-sheet flex min-h-[10in] flex-col items-center justify-between rounded-lg border bg-white px-10 py-12 text-center text-black shadow-sm print:min-h-[9.9in]"
        data-sign="find-your-match"
      >
        <p className="text-xl font-semibold tracking-wide">
          {shownYear} {BRAND.longName}
        </p>

        <div className="space-y-3">
          <h1 className="text-7xl font-bold tracking-tight">Find your match</h1>
          <p className="text-2xl">Your court, your next match, and how many are ahead of you.</p>
        </div>

        <div className="space-y-4">
          <p className="text-4xl font-bold uppercase tracking-[0.2em]">Scan here</p>
          <div
            role="img"
            aria-label="QR code for Find your match"
            className="mx-auto w-[5in] [&>svg]:h-auto [&>svg]:w-full"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>

        <div className="space-y-1">
          <p className="text-lg">or open</p>
          <p className="break-all font-mono text-2xl font-semibold">{shownUrl}</p>
          <p className="pt-2 text-base">Updates are live but can lag. Please pay attention to announcements.</p>
        </div>
      </div>
    </main>
  );
}
