/**
 * Dish colour coding, in one place.
 *
 * The people laying the sensei table are reading a list of names to find out
 * which plate goes where, and they are doing it while carrying plates. A word
 * in a column is correct and slow; a colour they can pick out of thirty rows
 * at a glance is what the job actually wants. So the sensei list carries both
 * — the swatch **and** the label, never the swatch alone, because a colour is
 * a second channel and never the only one: photocopies lose it, colour-blind
 * volunteers lose two of these five, and the price list can change.
 *
 * **The colour follows the option's position on the price list, not its
 * name.** `/admin/pricing` decides the order of the choices under an item;
 * this maps position 0 → `--dish-1` and so on. That means chicken and beef
 * hold the same two colours on Saturday lunch and Sunday lunch because they
 * are listed in the same order on both, which is the useful outcome — and it
 * is an outcome of the configuration rather than of a lookup table here
 * matching on the word "beef", which would be wrong the first time a caterer
 * offered pork.
 *
 * Positions past the fifth fall to muted grey, which is legible and says
 * nothing — the same call `courtClass` makes for a court with no token. Five
 * is chosen against the three the busiest item has ever had.
 *
 * The tokens are defined in globals.css and checked against `--card` in both
 * themes by `npm run verify:contrast`; adding a sixth means adding both.
 */
export const DISH_CLASS: readonly string[] = [
  "bg-dish-1/12 text-dish-1",
  "bg-dish-2/12 text-dish-2",
  "bg-dish-3/12 text-dish-3",
  "bg-dish-4/12 text-dish-4",
  "bg-dish-5/12 text-dish-5",
];

export function dishClass(optionIndex: number): string {
  return DISH_CLASS[optionIndex] ?? "bg-muted text-muted-foreground";
}
