"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/**
 * Move sideways between divisions without going back to the index — and open
 * with the one you are on in view.
 *
 * `/brackets/[divisionId]` had a "back to brackets" link and nothing else, so
 * reading two draws meant index → draw → index → draw. Somebody in a hall
 * comparing their own division against the one on the next court did that four
 * times.
 *
 * **The second `"use client"` under `src/app/(program)`, and the reason is one
 * line of it.** Sixteen divisions overflow the strip, so the active one starts
 * off-screen — on Men's Kyu the strip opened at Freshman Youth and the page
 * looked like it had lost you. Nothing on the server can scroll a box.
 *
 * **What it costs, measured against the rule `program-chrome.tsx` states.** The
 * bundle half is spent, and it is small: these pages already ship Next's router
 * for `<Link>`. The content half is spent *narrowly* and is worth naming rather
 * than glossing — this is the first client component under `(program)` to
 * receive anything derived from Firestore. What it receives is the division id,
 * its name and its href: three fields of `getPublicDraws`' already-projected
 * public shape, every one of them printed on the page in plain text a few
 * pixels away. No stored document is passed whole, and nothing here touches a
 * registration or a person. Anything about a *competitor* stays server-side.
 *
 * **`href` is a string per row, not a function.** A function prop cannot cross
 * the server/client boundary — it is not serializable, and the failure is a
 * build error rather than a wrong page, but the shape is worth keeping: the
 * caller decides the route, and this only draws it.
 */
export function DivisionStrip({
  divisions,
  activeId,
}: {
  divisions: { id: string; name: string; href: string }[];
  activeId: string;
}) {
  const boxRef = useRef<HTMLElement>(null);
  const currentRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const scroller = boxRef.current;
    const item = currentRef.current;
    if (!scroller || !item) return;

    /*
     * The container's own `scrollLeft`, never `scrollIntoView`.
     *
     * `scrollIntoView` walks up every scrollable ancestor, so on a phone — where
     * the strip sits below the header and the page itself scrolls — it jumps
     * the whole document down to the strip on load. Adjusting one number moves
     * exactly the box that overflows and nothing else.
     *
     * **Measured with `getBoundingClientRect`, not `offsetLeft`.** `offsetLeft`
     * is relative to the nearest *positioned* ancestor, which is not this
     * scroller — nothing here sets `position` — so the first version of this
     * line scrolled by a number measured from the wrong origin and left the
     * active division clipped against the left edge. Rects are relative to the
     * viewport for both elements, so their difference is the distance to move
     * whatever either one is nested in.
     */
    const box = scroller.getBoundingClientRect();
    const chip = item.getBoundingClientRect();
    scroller.scrollLeft += chip.left - box.left - (box.width - chip.width) / 2;
  }, [activeId]);

  if (divisions.length < 2) return null;

  return (
    <nav aria-label="Divisions" ref={boxRef} className="min-w-0 overflow-x-auto">
      <ul className="flex w-max items-stretch divide-x divide-rule">
        {divisions.map((division) => {
          const isCurrent = division.id === activeId;
          return (
            <li key={division.id}>
              <Link
                ref={isCurrent ? currentRef : undefined}
                href={division.href}
                aria-current={isCurrent ? "page" : undefined}
                className={cn(
                  "flex h-full items-center border-b-2 px-4 py-2.5 text-sm whitespace-nowrap transition-colors",
                  isCurrent
                    ? "border-primary bg-band-quiet font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:bg-band-quiet hover:text-foreground"
                )}
              >
                {division.name}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
