import { redirect } from "next/navigation";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { PageAccessBadge } from "@/components/page-access-badge";
import { eventYear } from "@/lib/events-store";
import { requireViewer } from "@/lib/roles";
import { getLiveTournamentYear, getTournamentYear } from "@/lib/config";
import { isRehearsalYear } from "@/lib/rehearsal";
import { previewDate } from "@/lib/rehearsal-session";
import { viewAsRole } from "@/lib/view-as-session";
import { effectiveRole } from "@/lib/view-as";
import { PreviewDateBar } from "./preview-date-bar";
import { RehearsalBar } from "./rehearsal-bar";
import { ViewAsBar } from "./view-as-bar";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const guard = await requireViewer();

  if (!guard.ok) {
    // 401 means no session at all — send them to sign in. 403 means they are
    // signed in as somebody the organizer app doesn't know, which needs
    // saying plainly rather than bouncing them into a login loop.
    if (guard.status === 401) redirect("/login?from=/admin");
    return (
      <main className="flex min-h-svh items-center justify-center p-6">
        <div className="max-w-md space-y-2 text-center">
          <h1 className="text-lg font-semibold">Not authorized</h1>
          <p className="text-sm text-muted-foreground">{guard.error}</p>
          <p className="text-sm text-muted-foreground">
            Signed in as {guard.status === 403 ? "an account without access" : "an unknown account"}.
            Ask an organizer to add you, or sign out and try another account.
          </p>
        </div>
      </main>
    );
  }

  const { session } = guard;
  /*
   * Two roles from here down, and they are not interchangeable.
   *
   * `session.staff!.role` is the real one and is what every `require*()` guard
   * on every page below this layout keeps reading — this layout does not pass
   * it to them and could not weaken them if it tried. `drawnAs` is the preview,
   * and it is used for exactly two things, both of which only decide what is
   * *drawn*: which entries the sidebar lists, and which of `/admin`'s two
   * dashboards the access badge names. If a third use ever appears, check it is
   * still only deciding what is drawn.
   */
  const realRole = session.staff!.role;
  const previewing = await viewAsRole();
  const drawnAs = effectiveRole(realRole, previewing);
  const year = await getTournamentYear();
  /*
   * The sidebar prints this, and for an event whose id is not its year the
   * threaded key is that id. `eventYear` is the cached way
   * back from an id to the year the event actually is.
   */
  const shownYear = await eventYear(year);
  // The live year is read only to *name* it on the bar. The bar's whole job is
  // to say which tournament you are not looking at, and "not 2026" is the fact
  // somebody needs — "a rehearsal" is not.
  const liveYear = isRehearsalYear(year) ? await getLiveTournamentYear() : null;
  // The organizer app does not read the preview date — nothing here is
  // date-driven — but the bar belongs on it anyway, because this is where the
  // preview is switched off and a preview you cannot find is one you forget.
  const previewedDate = await previewDate();

  /*
   * The organizer app is the reason the role picker exists, so the bar has to
   * be here — a visitor who switches to Admin lands on screens with no other
   * sign that any of it is a copy. It is also the only way back out: without
   * this, leaving means clearing a cookie by hand.
   */

  return (
    <SidebarProvider>
      <AppSidebar
        role={drawnAs}
        email={session.email}
        name={session.staff!.name}
        year={shownYear}
      />
      <SidebarInset>
        {liveYear && <RehearsalBar liveYear={liveYear} />}
        {previewedDate && <PreviewDateBar date={previewedDate} />}
        {previewing && <ViewAsBar role={previewing} />}
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          {/*
           * Top right on every organizer page, which is the corner somebody
           * checks before handing out an account.
           *
           * `drawnAs` is passed for one route: `/admin` renders two different
           * dashboards, and the badge has to name the one on screen rather than
           * the lowest role that can open the URL. See `renderedAccessLevelFor`
           * — everywhere else this argument changes nothing.
           */}
          <PageAccessBadge className="ml-auto" drawnAs={drawnAs} />
        </header>
        <div className="flex-1">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
