import Link from "next/link";
import { redirect } from "next/navigation";

import { ThemeToggle } from "@/components/theme-toggle";
import { getLiveTournamentYear, getTournamentYear } from "@/lib/config";
import { isRehearsalYear } from "@/lib/rehearsal";
import { requireStaff } from "@/lib/roles";
import { RehearsalBar } from "../admin/rehearsal-bar";

/**
 * The scorekeeper shell.
 *
 * No sidebar, on purpose. This runs on a borrowed tablet at a court table for
 * eight hours, held by somebody who is also watching the match — every pixel of
 * chrome is a pixel not showing the score, and every extra link is a way to end
 * up somewhere they cannot get back from.
 */
export default async function ScoreLayout({ children }: { children: React.ReactNode }) {
  const guard = await requireStaff();

  if (!guard.ok) {
    if (guard.status === 401) redirect("/login?from=/score");
    return (
      <main className="flex min-h-svh items-center justify-center p-6">
        <div className="max-w-md space-y-2 text-center">
          <h1 className="text-lg font-semibold">Not authorized</h1>
          <p className="text-sm text-muted-foreground">{guard.error}</p>
          <p className="text-sm text-muted-foreground">
            Score a Court needs a staff account. Ask an organizer to add you.
          </p>
        </div>
      </main>
    );
  }

  /*
   * A staff account cannot *enter* a rehearsal — that is admin and above — but
   * an admin who is in one can open a court, and this is a screen somebody
   * scores eight hours of real matches on. It has to say which tournament it
   * is writing to.
   */
  const year = await getTournamentYear();
  const liveYear = isRehearsalYear(year) ? await getLiveTournamentYear() : null;

  return (
    <div className="flex min-h-svh flex-col">
      {liveYear && <RehearsalBar liveYear={liveYear} />}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
        <Link href="/score" className="text-sm font-semibold tracking-tight">
          Score a Court
        </Link>
        <span className="ml-auto truncate text-xs text-muted-foreground">
          {guard.session.staff?.name ?? guard.session.email}
        </span>
        <ThemeToggle />
      </header>
      <div className="flex-1">{children}</div>
    </div>
  );
}
