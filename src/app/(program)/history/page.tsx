import Image from "next/image";
import Link from "next/link";

import { BRAND, LABELS } from "@/lib/branding";
import { PageHeading, SectionHeading } from "../program-chrome";

export const metadata = {
  title: "History",
  description: `Where ${BRAND.name} came from.`,
};

/**
 * Where the gathering came from.
 *
 * **This page ships as a placeholder and is meant to be rewritten.** It is the
 * one page in the app whose content cannot be seeded, imported or derived: it
 * is your event's own account of itself. Replace `PARAGRAPHS`, `MOTTO` and
 * `PHOTOS` with yours and delete this note.
 *
 * **Static, and no publish switch.** This is the program's own account of
 * itself, the same standing as Divisions and Officials — not something the day
 * produces. It reads no Firestore at all, so it stays fast on hall wifi and
 * never has a "not published yet" state.
 *
 * **No seminar or tournament number is printed here.** The count belongs to the
 * hero on `/`, which reads `settings.seminarNumber` / `tournamentNumber`; a
 * number typed into this page in prose is a number that goes stale the year
 * nobody remembers to change it, and then the two pages disagree. Tell the
 * lineage in words instead and let `/archive` hold the real placings.
 *
 * If you carry over text or photographs from another organisation's site, get
 * their permission and keep their credit — the wording of a credit line is
 * theirs, not yours to tidy.
 */

/** Your event's story, one string per paragraph. */
const PARAGRAPHS: readonly string[] = [
  `${BRAND.longName} is an annual gathering of ${LABELS.dojos} for a weekend of ` +
    `practice and competition. Replace this paragraph with how yours began — when, ` +
    `who started it, and which ${LABELS.dojos} were there at the start.`,
  `A second paragraph is a good place for how the event got its name, or for the ` +
    `teachers who have shaped it. Add or remove entries in PARAGRAPHS freely; the ` +
    `page lays out however many you give it.`,
];

/** Optional. A line the event is known by, or `null` to hide the block. */
const MOTTO: { text: string; attribution: string } | null = null;

/**
 * Optional. Paths under `public/`, e.g. `/history/2024-finals.jpg`.
 *
 * Empty by default so a fresh clone has no broken images. The first entry is
 * shown wide; the rest fall into a grid.
 */
const PHOTOS: readonly string[] = [];

/** Optional credit for the photographs above, or `null`. */
const PHOTO_CREDIT: string | null = null;

export default function HistoryPage() {
  const [lead, ...rest] = PHOTOS;

  return (
    <>
      <PageHeading title="History" />

      <div className="max-w-2xl space-y-4 text-sm leading-relaxed text-muted-foreground">
        {PARAGRAPHS.map((text, i) => (
          <p key={i}>{text}</p>
        ))}
      </div>

      {MOTTO ? (
        <figure className="max-w-2xl border-l-2 border-brand-accent pl-4">
          <blockquote className="text-base font-medium text-foreground">
            &ldquo;{MOTTO.text}&rdquo;
          </blockquote>
          <figcaption className="mt-1 text-xs text-muted-foreground">
            {MOTTO.attribution}
          </figcaption>
        </figure>
      ) : null}

      {lead ? (
        <section className="space-y-3">
          <SectionHeading>Photographs</SectionHeading>
          <div className="overflow-hidden rounded-lg border bg-card">
            <Image
              src={lead}
              alt={`${BRAND.name} ${LABELS.seminar} and tournament`}
              width={1200}
              height={429}
              sizes="(min-width: 768px) 42rem, 100vw"
              className="h-auto w-full object-cover"
            />
          </div>
          {rest.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rest.map((src) => (
                <li key={src} className="overflow-hidden rounded-lg border bg-card">
                  <Image
                    src={src}
                    alt={`${BRAND.name} ${LABELS.seminar} and tournament`}
                    width={800}
                    height={800}
                    sizes="(min-width: 1024px) 14rem, (min-width: 640px) 45vw, 100vw"
                    className="h-auto w-full object-cover"
                  />
                </li>
              ))}
            </ul>
          ) : null}
          {PHOTO_CREDIT ? (
            <p className="text-xs text-muted-foreground">{PHOTO_CREDIT}</p>
          ) : null}
        </section>
      ) : null}

      <p className="max-w-2xl text-sm text-muted-foreground">
        For the placings from the tournaments the app has run, see{" "}
        <Link href="/archive" className="underline underline-offset-4 hover:text-foreground">
          Past years
        </Link>
        .
      </p>
    </>
  );
}
