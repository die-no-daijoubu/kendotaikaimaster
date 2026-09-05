/**
 * Comparing two people's names.
 *
 * Pure, and deliberately conservative: this decides whether the person in
 * front of you is the person on a list, and both possible mistakes are real.
 * Matching too loosely comps the wrong K. Oda — a revenue loss, and unfair to
 * the K. Oda who paid. Matching too tightly charges an invited guest, which is
 * embarrassing but visible and refundable.
 *
 * So the rule is: normalise away everything that is *presentation* (case,
 * accents, punctuation, doubled spaces) and nothing that is *identity*. No
 * initials, no nicknames, no edit distance, no surname-only comparison.
 * "K. Oda" does not match "Kenji Oda", and it should not.
 */

/**
 * The comparison key for a full name.
 *
 * Same convention as `Person.nameKey`, which exists so cross-year identity can
 * be matched the same way this is.
 */
export function nameKey(name: string): string {
  return (
    name
      .normalize("NFD")
      // Strip combining accents: "Ōta" and "Ota" are the same person written
      // by two different registration forms.
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      // Apostrophes and hyphens are punctuation in a name, not content.
      .replace(/[’'`.,]/g, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** "Kei", "Watanabe" → the key for "Kei Watanabe". */
export function fullNameKey(firstName: string | undefined, lastName: string | undefined): string {
  return nameKey([firstName ?? "", lastName ?? ""].join(" "));
}

/** Case-insensitive, whitespace-trimmed. Addresses are not case-sensitive. */
export function emailKey(email: string | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/**
 * Whether every word somebody typed prefixes a word in `haystack`.
 *
 * Order-independent and prefix-based, never edit distance: "dak qui" and "qui
 * dak" both find Dakota Quimby, and neither confidently offers the wrong person.
 * The reasoning is `matchesQuery`'s in `lib/check-in.ts`, where this algorithm
 * was written for a door with a real person standing at it — a printed sheet's
 * own headers had the forename and surname columns the other way round from
 * their labels, so "which order did they type it in" has a known answer of
 * "either".
 *
 * **Here rather than in either caller**, because there are now two searches
 * over people in this app and they must not drift into disagreeing about what
 * counts as a match. What they do *not* share is policy: the desk searches
 * registrations and shows everything for an empty query, while `publicMatches`
 * searches only what is published and refuses a query under two characters.
 * Those belong to the callers. This is the comparison and nothing else.
 *
 * `haystack` is normalised here, so a caller may pass a raw name; one that has
 * already normalised its own key loses nothing by passing it through again.
 */
export function termsMatch(haystack: string, query: string): boolean {
  const terms = nameKey(query).split(" ").filter(Boolean);
  if (!terms.length) return true;
  const words = nameKey(haystack).split(" ").filter(Boolean);
  return terms.every((term) => words.some((word) => word.startsWith(term)));
}
