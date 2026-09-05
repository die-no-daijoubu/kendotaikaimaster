import { Section } from "./section";

/**
 * Who is teaching this year.
 *
 * The seminar exists because guest instructors are invited to lead it, so on
 * the landing page they come right after the dates. This is the same list the
 * `/officials` page prints first, narrowed here to the name and the grade —
 * the two things the flyer's front page carries.
 *
 * Fed from the officials the organizer typed on `/admin/config`; an empty
 * `guest-sensei` group renders **no section at all**, the same way every other
 * section on this page stays quiet until it has something to say. Bios and
 * photographs are a later request and a schema change — not here.
 */
export function GuestSenseiSection({
  sensei,
}: {
  sensei: { name: string; detail?: string }[];
}) {
  if (!sensei.length) return null;

  return (
    <Section title="Guest instructors">
      {/*
        Square cards rather than a divided list.

        These are the people the seminar exists for, and a row in a list gives
        them the same weight as a line in a price table. A card each, all the
        same size, reads as a panel of faces — which is what it will literally
        become when photographs arrive.

        **The monogram is a placeholder for a photograph, not decoration**, so
        it is sized and positioned where the photograph will go. `--brand-*` is
        the right fill for it: those two tokens are fixed in both themes on
        purpose, so the circle cannot invert out from under the initials the
        way a theme-aware pair would.

        Built with a plain span rather than `components/ui/avatar.tsx`, which is
        a client component — `EventDetails` is a server component and stays one,
        and there is no image to fall back *from* until the schema carries one.
      */}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {sensei.map((person) => (
          <li key={person.name} className="min-w-0">
            {/*
              A filled tile, not an outlined box.

              **The fill is what makes the edge**, which is the only way to
              drop the outline honestly: `--card` is `oklch(1 0 0)` against a
              `0.9907` background — a one percent difference — so a white card
              with its ring removed is a card nobody can see. A dark tile needs
              no outline at all, and it reads the same on the plain ground and
              on a quiet band, which matters because a section that goes quiet
              moves every band after it.

              `--brand-primary` and `--brand-accent` are the two tokens fixed in
              both themes, so this tile cannot invert; both pairings used here
              are already contrast-tested.
            */}
            <div className="flex aspect-square min-w-0 flex-col items-center justify-center gap-2 bg-brand-primary p-4 text-center text-brand-primary-foreground">
              <span
                aria-hidden
                className="flex size-14 shrink-0 items-center justify-center bg-brand-accent font-heading text-base font-semibold text-brand-accent-foreground"
              >
                {initials(person.name)}
              </span>
              {/*
                `break-words`, because a card with a fixed aspect ratio cannot
                grow to fit "Robin Kowalski-Yamamoto" and the alternative is a
                name running out over the border.
              */}
              <span className="font-heading text-base leading-snug font-medium break-words">
                {person.name}
              </span>
              {/* Not `--muted-foreground`: that token is tuned against the page
                  ground, and on the indigo tile it is barely there. The tile's
                  own foreground at reduced opacity stays on a tested pair. */}
              {person.detail && (
                <span className="text-sm break-words opacity-80">{person.detail}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/**
 * First and last initial — "Robin Kowalski" → "RK".
 *
 * Local and presentational on purpose. `lib/names.ts` deliberately does no
 * initial-matching (its own note says why), and `publication.ts`'s shorteners
 * answer "what may a stranger be told this person is called", which is a
 * different question with a rule attached. This is two letters in a circle.
 *
 * A one-word name gives one letter rather than a doubled one, and a name with
 * no letters at all gives nothing — the circle is `aria-hidden` and the name is
 * printed underneath it either way, so an empty monogram loses no information.
 */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}
