import Link from "next/link";

import { formatEligibility } from "@/lib/divisions";
import type { Division } from "@/types";

import { Section } from "./section";

/** Every division and who may enter it. The rules for each are on `/divisions`. */
export function DivisionsSection({ divisions }: { divisions: Division[] }) {
  if (!divisions.length) return null;

  // The counts used to open this paragraph — "13 individual and 3 team
  // divisions" — and came out with the rest of a copy pass, because a number
  // the page states is a number the page has to keep right while divisions are
  // still being merged on entries.

  return (
    <Section title="Divisions">
      <p className="text-sm text-muted-foreground">
        You may enter one individual division and one team division.{" "}
        <Link href="/divisions" className="underline underline-offset-4">
          The rules for each
        </Link>
        . Divisions are subject to change based on registrations.
      </p>
      <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
        {divisions.map((d) => (
          <li
            key={d.id}
            className="flex items-baseline justify-between gap-4 border-b border-border/60 pb-2"
          >
            <span className="text-sm font-medium">{d.name}</span>
            <span className="shrink-0 text-right text-xs text-muted-foreground">
              {d.eligibility.note ?? formatEligibility(d.eligibility)}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
