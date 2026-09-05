import { getLiveTournamentYear, getTournamentYear } from "@/lib/config";
import { isRehearsalYear } from "@/lib/rehearsal";
import { previewDate } from "@/lib/rehearsal-session";
import { PreviewDateBar } from "../admin/preview-date-bar";
import { RehearsalBar } from "../admin/rehearsal-bar";

/**
 * The registration tree's only shared chrome, and it exists for one reason.
 *
 * Every page under `/register` builds its own `Shell` — they are deliberately
 * plain, single-purpose screens rather than pages in the program's frame, and
 * that is right. But it left seven pages with nothing in common, and the
 * rehearsal needs exactly one thing on all of them: **the bar
 * that says this registration is not real.**
 *
 * These are the pages the rehearsal exists to exercise. An organizer walking
 * the form, paying and reading a receipt has to be able to tell at a glance
 * that they are in {@link REHEARSAL_YEAR} and not in the year the public is
 * registering for — and this is the one tree where that could otherwise be
 * indistinguishable, because a receipt looks like a receipt.
 *
 * It costs no cache: every page below is already `force-dynamic`, because which
 * window is open depends on today's date and because they all read a session.
 */
export default async function RegisterLayout({ children }: { children: React.ReactNode }) {
  const year = await getTournamentYear();
  const liveYear = isRehearsalYear(year) ? await getLiveTournamentYear() : null;
  const previewedDate = await previewDate();

  return (
    <>
      {liveYear && <RehearsalBar liveYear={liveYear} />}
      {previewedDate && <PreviewDateBar date={previewedDate} />}
      {children}
    </>
  );
}
