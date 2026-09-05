import { ChevronDown } from "lucide-react";

/**
 * The two shapes every section on the landing page is built from.
 *
 * Extracted when the page was split into a file per section: nine files each
 * repeating `<section className="space-y-3">` and an `h2` is nine chances for
 * one heading to drift a size away from the rest, which is exactly what
 * happened to the venue list's spacing before the split.
 */

export function Section({
  title,
  id,
  collapsible,
  children,
}: {
  title: string;
  /**
   * An anchor, for a link that wants to land on this section.
   *
   * Added for the registration form's "What each day costs", which sends
   * somebody here rather than repeating the price list beside a field —
   * `scroll-mt` so the heading is not left under the sticky header.
   */
  id?: string;
  /**
   * Start folded, behind its own heading.
   *
   * **Only for a section somebody goes looking for**, never for one they need
   * to be told. The dates, the divisions and the prices are why the page
   * exists; folding those away to look tidier would hide the answer from
   * somebody who came for it and call it design. A hotel list and a contact
   * address are the other kind — nobody scrolls past them by accident, and
   * they are read once by the few people they apply to.
   *
   * A `<details>`, so it opens with no JavaScript and is keyboard-operable and
   * findable by the browser's own find-in-page, which a div toggled by state is
   * not.
   */
  collapsible?: boolean;
  children: React.ReactNode;
}) {
  /*
   * A full-bleed band, not a card on a page.
   *
   * The `<section>` spans the viewport and carries the band colour; the column
   * inside it is what keeps the text readable. That inversion is the whole
   * change: eight sections stacked on one background is the shape this app had
   * and the shape every other deployment of it has, and it is what made two
   * sites obviously one product.
   *
   * **The alternation is not decided here.** `app/page.tsx` tints every second
   * one with `nth-of-type`, which is deliberate rather than lazy — each section
   * decides on its own whether it has anything to say and returns null when it
   * does not, so an index counted in JavaScript would put two quiet bands side
   * by side the moment a tournament had no hotels. `nth-of-type` counts only
   * the sections that actually rendered.
   *
   * `border-t` on every band and `first:border-t-0` on the first: the rule
   * belongs *between* two sections, and one above the first would read as a
   * line under the hero.
   */
  return (
    <section
      className="scroll-mt-24 border-t border-rule first:border-t-0"
      {...(id ? { id } : {})}
    >
      <div className="mx-auto w-full max-w-5xl space-y-4 px-4 py-10 sm:px-6 sm:py-14">
        {collapsible ? (
          <details className="group/section space-y-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-heading text-lg font-semibold tracking-tight [&::-webkit-details-marker]:hidden">
              {title}
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open/section:rotate-180"
                aria-hidden
              />
            </summary>
            <div className="mt-4 space-y-4">{children}</div>
          </details>
        ) : (
          <>
            <h2 className="font-heading text-lg font-semibold tracking-tight">{title}</h2>
            {children}
          </>
        )}
      </div>
    </section>
  );
}

/**
 * An organizer's own paragraphs, as they typed them.
 *
 * These fields are pasted out of the flyer into a textarea, so the line breaks
 * are the author's and are the only structure the text has. Rendering the
 * whole value as one string collapses them and turns a three-point instruction
 * into one run-on sentence; splitting on blank lines only would do the same to
 * text that is single-spaced. So every non-empty line becomes a paragraph,
 * which is what a person typing into a box means by pressing Return.
 *
 * Never rendered as HTML — this is text an organizer typed, printed as text.
 */
export function Prose({ text, className }: { text: string; className?: string }) {
  const paragraphs = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (!paragraphs.length) return null;

  return (
    <div className={className ?? "space-y-2 text-sm text-muted-foreground"}>
      {paragraphs.map((line, i) => (
        <p key={i}>{line}</p>
      ))}
    </div>
  );
}
