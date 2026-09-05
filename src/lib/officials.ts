import type { Official, OfficialGroup } from "@/types";

/**
 * How the officials list is grouped, and what each group is called.
 *
 * Pure, and here rather than in `/admin/config/officials-editor.tsx` for the
 * reason `LIVE_REGISTRATION_STATUSES` moved out of `lib/tournament.ts`: the
 * editor is a client component, and the public `/officials` page is a server
 * one. A second copy of these labels is a program page and an organizer's
 * screen disagreeing about what "Leadership" is called — which is invisible
 * until somebody prints the program from one and reads the site for the other.
 *
 * The order is the order the program prints: the guests first, then the people
 * who invited them, then the people running the weekend.
 */
export const OFFICIAL_GROUP_ORDER: readonly OfficialGroup[] = [
  "guest-sensei",
  "leadership",
  "committee",
  "organizers",
  "court-managers",
  "media",
  "consulate",
] as const;

export const OFFICIAL_GROUP_LABEL: Record<OfficialGroup, string> = {
  "guest-sensei": "Guest sensei",
  leadership: "Leadership",
  committee: "Committee",
  organizers: "Organizers",
  "court-managers": "Court managers",
  media: "Media",
  consulate: "Consulate",
};

export interface OfficialGrouping<T> {
  group: OfficialGroup;
  label: string;
  rows: T[];
}

/**
 * The officials, grouped and in printing order, with empty groups dropped.
 *
 * Empty groups are dropped rather than rendered as headings with nothing under
 * them: most years fill three or four of the seven, and a page of empty
 * headings reads as a page that failed to load.
 */
export function groupOfficials<T extends Pick<Official, "group" | "order" | "name">>(
  officials: T[]
): OfficialGrouping<T>[] {
  return OFFICIAL_GROUP_ORDER.map((group) => ({
    group,
    label: OFFICIAL_GROUP_LABEL[group],
    rows: officials
      .filter((o) => o.group === group)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
  })).filter((section) => section.rows.length > 0);
}
