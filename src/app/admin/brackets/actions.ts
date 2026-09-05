"use server";

import { revalidatePath } from "next/cache";

import {
  generateAllBrackets,
  generateBracket,
  setBracketPublished,
  swapBracketEntrants,
} from "@/lib/brackets-admin";
import { clearStatedGroupOrder, setStatedGroupOrder } from "@/lib/group-order";
import { generateTiebreak, removeTiebreak } from "@/lib/tiebreak-admin";
import { reinstateEntrant, withdrawEntrant } from "@/lib/matches-admin";
import { setDivisionOffline } from "@/lib/mutations";

/**
 * Every one of these revalidates `/admin/matches` as well as its own page.
 * Generating a draw creates the matches that screen lists, and an organizer who
 * generates and then switches tabs should not be looking at yesterday's board.
 */

export async function generateBracketAction(divisionId: string, discardResults = false) {
  const result = await generateBracket(divisionId, { discardResults });
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/admin/results");
    revalidatePath("/print");
  }
  return result;
}

export async function generateAllBracketsAction() {
  const result = await generateAllBrackets();
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/admin/results");
    revalidatePath("/print");
  }
  return result;
}

export async function setBracketPublishedAction(divisionId: string, published: boolean) {
  const result = await setBracketPublished(divisionId, published);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/print");
  }
  return result;
}

/**
 * Marking somebody who did not turn up, and taking the mark off.
 *
 * Both revalidate the score screens as well: recording a walkover settles real
 * matches, and a court table whose board still lists one is a court table
 * about to call two people who are not coming.
 */
export async function withdrawEntrantAction(input: unknown) {
  const result = await withdrawEntrant(input);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/admin/results");
    revalidatePath("/score");
    revalidatePath("/print");
  }
  return result;
}

export async function reinstateEntrantAction(divisionId: string, entrantId: string) {
  const result = await reinstateEntrant(divisionId, entrantId);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/score");
    revalidatePath("/print");
  }
  return result;
}

/**
 * Taking a division off the public pages, or putting it back.
 *
 * Revalidates `/` as well as this screen, because that is where the public
 * pages will live once lands — nothing reads the state yet, and
 * wiring it now is cheaper than remembering to.
 */
export async function setDivisionOfflineAction(input: unknown) {
  const result = await setDivisionOffline(input);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/divisions");
    revalidatePath("/");
  }
  return result;
}

/**
 * The shunin's order for a tied group, and taking it off again.
 *
 * Both revalidate the public pages as well as the organizer's, because the
 * whole point is that a slot which was blank now has a name in it — `/brackets`
 * and `/scores` are showing the same empty box the organizer is looking at.
 */
export async function setStatedGroupOrderAction(input: unknown) {
  const result = await setStatedGroupOrder(input);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/admin/results");
    revalidatePath("/brackets");
    revalidatePath("/scores");
    revalidatePath("/print");
  }
  return result;
}

export async function clearStatedGroupOrderAction(
  divisionId: string,
  groupLabel: string,
  entrantIds: string[]
) {
  const result = await clearStatedGroupOrder(divisionId, groupLabel, entrantIds);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/admin/results");
    revalidatePath("/brackets");
    revalidatePath("/scores");
    revalidatePath("/print");
  }
  return result;
}

/**
 * Adding a daihyosen to a published bracket, and taking an unfought one away.
 *
 * Revalidates the score screens as well as the brackets: this creates a real
 * match that a court table has to call on, and a board still missing it is a
 * board that will not show the thing everybody is waiting for.
 */
export async function generateTiebreakAction(input: unknown) {
  const result = await generateTiebreak(input);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/admin/results");
    revalidatePath("/score");
    revalidatePath("/brackets");
    revalidatePath("/scores");
    revalidatePath("/schedule");
  }
  return result;
}

export async function removeTiebreakAction(matchId: string) {
  const result = await removeTiebreak(matchId);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/admin/results");
    revalidatePath("/score");
    revalidatePath("/brackets");
    revalidatePath("/scores");
    revalidatePath("/schedule");
  }
  return result;
}

export async function swapEntrantsAction(divisionId: string, a: string, b: string) {
  const result = await swapBracketEntrants(divisionId, a, b);
  if (result.ok) {
    revalidatePath("/admin/brackets");
    revalidatePath("/admin/matches");
    revalidatePath("/print");
  }
  return result;
}
