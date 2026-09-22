/**
 * The entry engine: who may enter what, what it costs, and what a complete
 * entry is — the half of the pure code that runs *before* the day.
 *
 * The second front door, kept apart from `engine-day.ts` because the two
 * clusters share almost nothing: the day needs division rules and the type
 * vocabulary, and this needs eligibility, pricing and the collection policy.
 * A tool that draws brackets from a spreadsheet has no reason to carry a
 * price list, and a tool that quotes an entry has no reason to carry a
 * bracket tree.
 *
 * Same rules as the other door: pure only, exactly what each module exports,
 * and `npm run verify:engine` walks it.
 */
export * from "@/lib/eligibility";
export * from "@/lib/pricing";
export * from "@/lib/price-list";
export * from "@/lib/pricing-examples";
export * from "@/lib/registration-build";
export * from "@/lib/registration-window";
export * from "@/lib/registration-changes";
export * from "@/lib/registration-claim";
export * from "@/lib/registration-duplicates";
export * from "@/lib/meal-allocation";
export * from "@/lib/meals";
export * from "@/lib/collection-policy";
export * from "@/lib/waiver";
export * from "@/lib/shinsa";
export * from "@/lib/participation";
export * from "@/lib/roster-csv";
export * from "@/lib/dojo-entry";
export * from "@/lib/dojo-teams";
export * from "@/lib/team-name";
export * from "@/lib/dates";
export * from "@/lib/names";
