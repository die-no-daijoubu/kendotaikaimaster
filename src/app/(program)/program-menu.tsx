"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { ChevronDown, Menu } from "lucide-react";

import { activeNavKey, type NavKey, type NavLink, type ProgramNav } from "@/lib/program-nav";
import { cn } from "@/lib/utils";

/**
 * The menu, and **the only `"use client"` under `src/app/(program)`**.
 *
 * `program-chrome.tsx` explains why everything else here is a server component
 * and why that is worth keeping. This file is the one deliberate exception, so
 * it is worth writing down what bought it and what it did not cost.
 *
 * **What bought it.** Marking the page you are on needs the current path, and
 * nothing on the server can supply it here. A layout renders once and is then
 * kept across every client-side navigation beneath it, so reading an
 * `x-pathname` header in the layout froze the accent bar on whichever page you
 * first opened — click Brackets from Schedule and the heading changed while the
 * bar did not. Moving the chrome into a `template` does not help either: a
 * template is keyed by its own segment, and `(program)` is a route *group*
 * which contributes no path segment, so its key never changes between siblings.
 * That was measured, not assumed — a render timestamp stamped on the header
 * came back identical across two navigations. `usePathname()` is what is left,
 * and it is what every other Next app uses for this.
 *
 * **What it did not cost.** The rule this breaks has two halves and only one of
 * them is spent. The bundle half is spent, though these pages already load
 * Next's router for `<Link>`, so this is roughly a kilobyte on top of a client
 * runtime that was being shipped anyway. **The half about content is not
 * spent**, and must not be: this component's props are `ProgramNav` — link
 * keys, hrefs and labels, all of them literals from `lib/program-nav.ts` — and
 * nothing derived from a registration, a person or a stored document may ever
 * be added to them. That is the property that made the rule worth having, and
 * it still holds.
 *
 * It also fixes a bug the server version had: under a layout the phone
 * disclosure stayed open behind the page you had just tapped through to.
 */

/**
 * The desktop strip: the day-of pages flat, everything else behind a label.
 *
 * It used to print all twelve links in one row. That is a legible menu and it
 * is also the most generic thing a site can do with a nav, which is what made
 * two deployments of this app read as one website.
 *
 * **The split is by how often a page is opened, not by how many links fit.**
 * `lib/program-nav.ts` already sorts them that way and says why: `day` is read
 * in a hall, on a phone, once — those stay one click, because a menu that hides
 * "Find your match" on tournament morning has hidden the only thing anybody
 * came for. `reference` and `meta` are read while deciding what to enter and
 * once ever; a click is the right price for both.
 *
 * **The groups are the data's own.** Nothing here re-decides what belongs
 * where, so `verify:nav`'s 44 checks still describe the menu — they assert the
 * shape `programNav` returns, and this only chooses how to draw it.
 */
export function DeskNav({ nav }: { nav: ProgramNav }) {
  const active = activeNavKey(usePathname());

  return (
    /* No rule above the row: the vertical dividers between items already say
       this is a strip, and a horizontal line over them boxed it in. */
    <nav className="hidden lg:block">
      {/*
        Divided by rules, not by gaps — and **one flat row**, which is what
        makes that possible.

        The groups used to be wrapped in a div each, so a divider could only
        fall between the three blocks; `divide-x` inside a wrapper did not
        apply, because Tailwind emits it through a zero-specificity `:where()`
        that the links' own border utilities win against. Rather than fight
        that, every item is now a direct child of this row and carries its own
        `border-l`, with `first:border-l-0` suppressing the one that would hang
        off the left edge. `DeskGroup` returns a fragment for the same reason.

        Spacing is inside each item; a `gap` here would put air on both sides of
        every rule and undo it.
      */}
      <div className="mx-auto flex max-w-5xl items-stretch px-4 sm:px-6">
        <DeskGroup links={nav.day} active={active} />
        <DeskMenu label="Entries" links={nav.reference} active={active} />
        <DeskMenu
          label="About"
          links={nav.meta}
          active={active}
          align="right"
          className="ml-auto"
        />
      </div>
    </nav>
  );
}

/**
 * A named group of the strip, opened on click.
 *
 * A `<details>`, like the phone disclosure above it and for the same reason:
 * the open state belongs to the element, so it works before hydration and needs
 * no state of its own. The only thing React does is close it when the path
 * changes, which is the one behaviour the element cannot do for itself.
 *
 * **The label carries the "you are here" mark when one of its children has it.**
 * Without that, opening Participants would leave nothing in the strip marked at
 * all and the underline would look broken rather than absent. `aria-current`
 * stays on the child link — the summary is not the page.
 */
function DeskMenu({
  label,
  links,
  active,
  align = "left",
  className,
}: {
  label: string;
  links: NavLink[];
  active: string | null;
  align?: "left" | "right";
  className?: string;
}) {
  const pathname = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  if (!links.length) return null;
  const holdsActive = links.some((link) => link.key === active);

  return (
    <details ref={ref} className={cn("group relative flex shrink-0 items-stretch", className)}>
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center gap-1.5 border-b-2 border-l border-l-white/15 px-4 py-2.5 text-sm transition-colors [&::-webkit-details-marker]:hidden",
          holdsActive
            ? "border-b-brand-accent font-medium text-white"
            : "border-b-transparent text-white/80 hover:bg-white/10 hover:text-white"
        )}
      >
        {label}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div
        className={cn(
          "absolute top-full z-50 min-w-48 border border-white/15 bg-brand-primary py-1 shadow-xl",
          align === "right" ? "right-0" : "left-0"
        )}
      >
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            aria-current={link.key === active ? "page" : undefined}
            className={cn(
              "block px-3 py-2 text-sm",
              link.key === active
                ? "font-semibold text-brand-accent"
                : "text-white/85 hover:bg-white/10 hover:text-white"
            )}
          >
            {link.label}
          </Link>
        ))}
      </div>
    </details>
  );
}

/**
 * One group of the desktop strip.
 *
 * The accent underline is the "you are here" mark — it is the colour both
 * calls-to-action already use, and it is the one colour that carries on indigo
 * (8.2:1). `aria-current` says the same thing to a screen reader, which an
 * underline does not.
 *
 * `shrink-0` on the group, not only on the links inside it: a flex child may
 * shrink below its content, and links that refuse to shrink then spill out of a
 * box that has — which drew Results overlapping Divisions at exactly 1024px
 * while the row itself reported no overflow at all.
 */
function DeskGroup({ links, active }: { links: NavLink[]; active: string | null }) {
  if (!links.length) return null;
  /*
   * A fragment, not a wrapping div — see `DeskNav`. The links have to be direct
   * children of the row for `first:border-l-0` to mean "first in the strip"
   * rather than "first in this group".
   *
   * `border-b-2` and `border-l` are set separately on purpose: the bottom is
   * the "you are here" mark and changes colour, the left is the divider and
   * never does. Writing them as one `border` would make the underline colour
   * paint down the side of every item.
   */
  return (
    <>
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={link.key === active ? "page" : undefined}
          className={cn(
            "flex shrink-0 items-center border-b-2 border-l border-l-white/15 px-4 py-2.5 text-sm transition-colors first:border-l-0",
            link.key === active
              ? "border-b-brand-accent font-medium text-white"
              : "border-b-transparent text-white/80 hover:bg-white/10 hover:text-white"
          )}
        >
          {link.label}
        </Link>
      ))}
    </>
  );
}

/**
 * The phone and tablet disclosure.
 *
 * A plain `<details>` — the open state is the element's own, not React's, so
 * the menu still opens and closes before hydration. The only thing the effect
 * does is *close* it once the path has changed, which is the one behaviour the
 * element cannot do for itself.
 */
export function MobileMenu({ nav }: { nav: ProgramNav }) {
  const pathname = usePathname();
  const active = activeNavKey(pathname);
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  return (
    // No `ml-auto` here: where this sits is the caller's business. It used to
    // push itself right, which on the landing page's `justify-end` row beat the
    // row's own alignment and left the theme switch stranded at the far left.
    <details ref={ref} className="group lg:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2.5 py-3 text-sm font-medium text-white/90 [&::-webkit-details-marker]:hidden">
        <Menu className="size-5" aria-hidden />
        <span className="sr-only">Menu</span>
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="absolute inset-x-0 top-full z-50 border-t border-white/15 bg-brand-primary px-4 pb-5 pt-3 shadow-xl">
        <MobileGroup links={nav.day} active={active} />
        <MobileGroup links={nav.reference} active={active} />
        <MobileGroup links={nav.meta} active={active} />
      </div>
    </details>
  );
}

/**
 * One group of the phone disclosure. Separated by a rule rather than by space,
 * because a stacked list has no horizontal room to say it any other way.
 */
function MobileGroup({ links, active }: { links: NavLink[]; active: string | null }) {
  if (!links.length) return null;
  return (
    <div className="border-b border-white/10 py-1 last:border-b-0">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={link.key === active ? "page" : undefined}
          className={cn(
            "flex items-center gap-2 rounded-md px-2 py-2.5 text-sm",
            link.key === active ? "font-semibold text-brand-accent" : "text-white/85"
          )}
        >
          {link.key === active && (
            <span className="size-1.5 rounded-full bg-brand-accent" aria-hidden />
          )}
          {link.label}
        </Link>
      ))}
    </div>
  );
}

/**
 * The thumb-reach bar, and **which of its pages you are on**.
 *
 * It lived in `layout.tsx` until the organizer said the obvious thing about it:
 * *"I like that Find your match is prominent, but when I hit Brackets it's not
 * clear that it has changed."* It was not clear because it could not be — a
 * layout renders once and is kept across every navigation beneath it, which is
 * the same trap that froze the desk menu's accent bar in the
 * reason this file exists. So the bar moves here, where `usePathname` can
 * answer.
 *
 * **The primary action is not always the page you are on**, and that is the
 * point of the fix. `primaryAction` gives one accent button — Register, or Find
 * your match — and it stays accent wherever you are, because it is the thing to
 * *do*. What was missing is a second, quieter signal saying which of these
 * pages is currently open, so the two can be read apart at a glance.
 *
 * Props are link keys, hrefs and labels — literals from `lib/program-nav.ts` —
 * exactly as this file's opening note requires. Nothing stored comes near it.
 */
export function MobileBar({
  primary,
  links,
}: {
  /**
   * `primaryAction`'s answer, whose key may be `"register"` — a page with no
   * menu entry of its own, so it never matches `activeNavKey` and never marks
   * itself. That is correct: Register is somewhere to go, not somewhere the
   * program's own menu tracks you being.
   */
  primary: { href: string; label: string; key: NavKey | "register" };
  links: NavLink[];
}) {
  const pathname = usePathname();
  const active = activeNavKey(pathname);

  const item = (link: { href: string; label: string; key: string }, accent: boolean) => {
    const here = active === link.key;
    return (
      <Link
        key={link.href}
        href={link.href}
        aria-current={here ? "page" : undefined}
        className={cn(
          "relative flex h-11 items-center justify-center rounded-lg px-4 text-sm",
          accent
            ? "flex-1 bg-primary font-semibold text-primary-foreground"
            : "shrink-0 border font-medium",
          // The page you are on, said twice over: the outline the eye catches
          // and a bar under the label, so it does not rest on colour alone.
          //
          // **No low-alpha tint of the primary token here.** `check-contrast`
          // refuses one in a file that also uses that token's `-foreground`,
          // because the pair is only checked at full strength —'s
          // rule, and it caught this twice: once for the class, and once for a
          // comment naming the class, since it reads the source and not the
          // stylesheet.
          here && !accent && "border-primary bg-muted text-primary",
          here && accent && "ring-2 ring-inset ring-primary-foreground"
        )}
      >
        {link.label}
        {here && (
          <span
            aria-hidden
            className={cn(
              "absolute inset-x-4 bottom-1 h-0.5 rounded-full",
              accent ? "bg-primary-foreground" : "bg-primary"
            )}
          />
        )}
      </Link>
    );
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t bg-background/95 p-2 backdrop-blur lg:hidden">
      {item(primary, true)}
      {links.map((link) => item(link, false))}
    </div>
  );
}
