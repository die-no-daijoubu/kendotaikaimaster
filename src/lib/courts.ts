import type { CourtId } from "@/types";

/**
 * Court colour coding, in one place.
 *
 * A blue · B green · C amber · D purple · E red · F cyan, identical on the
 * schedule, the brackets, the live board and the printed program. Competitors
 * navigate the hall by these; two surfaces disagreeing sends someone to the
 * wrong court.
 *
 * The tokens are defined in globals.css and contrast-checked in both themes by
 * `npm run verify:contrast`. Adding a court means adding both — a `CourtId`
 * with no token falls through to the muted grey below, which is legible but
 * says nothing.
 */
export const COURT_CLASS: Record<CourtId, string> = {
  A: "bg-court-a/12 text-court-a",
  B: "bg-court-b/12 text-court-b",
  C: "bg-court-c/12 text-court-c",
  D: "bg-court-d/12 text-court-d",
  E: "bg-court-e/12 text-court-e",
  F: "bg-court-f/12 text-court-f",
};

export function courtClass(court: CourtId): string {
  return COURT_CLASS[court] ?? "bg-muted text-muted-foreground";
}
