/**
 * A starting roster of dojos.
 *
 * **These are invented.** They exist so a fresh install has something to click
 * on — a registration form with an empty dojo list cannot be tried at all.
 * Replace the whole array with your own before you open registration; nothing
 * in the app depends on any particular entry.
 *
 * Abbreviations are what organizers, shinpan and competitors actually read on
 * the day, because that is what fits on a bracket sheet. Keep them short and
 * keep them unique — the app does not enforce either, but a printed sheet with
 * two identical abbreviations is unreadable in the one place it matters.
 *
 * Dojos that never enter simply never get a registration. Ones that turn up for
 * the first time are created by the registration form's "Other, Not Listed"
 * path, so this list does not need to be exhaustive or kept up to date.
 */

export interface SeedDojo {
  abbrev: string;
  name: string;
  /** Host and affiliated clubs see the volunteer page and organizer dinner. */
  host?: boolean;
  note?: string;
}

export const SEED_DOJOS: SeedDojo[] = [
  { abbrev: "AKC", name: "Alderbrook Kendo Club" },
  { abbrev: "ASH", name: "Ashgrove Kendo Club" },
  { abbrev: "BAY", name: "Bayside Kenyukai" },
  { abbrev: "BRC", name: "Birchwood Kendo Dojo" },
  {
    abbrev: "CDK",
    name: "Cedar Hill Kendo Association",
    host: true,
    note: "Co-organizer.",
  },
  { abbrev: "CLK", name: "Clearwater Kendo Dojo" },
  { abbrev: "CVW", name: "Cliffview Kenyukai" },
  { abbrev: "DNM", name: "Dunmore Kendo Association" },
  { abbrev: "ELM", name: "Elmhurst Kendo Club" },
  {
    abbrev: "EVU",
    name: "Evanwood University Kendo Club",
    host: true,
    note: "Affiliated university club. Program headings use EVUK; brackets use EVU.",
  },
  { abbrev: "FRK", name: "Fairmont Kendo Kyokai" },
  { abbrev: "FXG", name: "Foxglove Kendo Kai" },
  { abbrev: "GLK", name: "Glenlake Kendo & Iaido" },
  { abbrev: "GRV", name: "Grovemont Kendo Dojo" },
  { abbrev: "HAR", name: "Harborview Kendo Club" },
  { abbrev: "HGF", name: "Highfield Kendo Club" },
  {
    abbrev: "IRO",
    name: "Ironwood Kendo Dojo",
    note: "Entered a previous year but did not compete — an example of the note field, which shows only to organizers.",
  },
  { abbrev: "KGK", name: "Kingsgate Kendo Club" },
  { abbrev: "LKS", name: "Lakeshore Kendo Alliance" },
  { abbrev: "LNW", name: "Lynnwood Kendo Dojo" },
  { abbrev: "MPL", name: "Maple Ridge Kendo Kai" },
  { abbrev: "MRD", name: "Meadowridge Kendo Kai" },
  { abbrev: "NGT", name: "Northgate Kendo Club" },
  { abbrev: "OKD", name: "Oakdale Kendo Dojo" },
  { abbrev: "ORC", name: "Orchard Hill Kendo Club" },
  { abbrev: "PIN", name: "Pinehurst Kenyukai" },
  { abbrev: "QYB", name: "Quarrybank Kendo Association" },
  { abbrev: "RVS", name: "Riverstone Kendo Club" },
  {
    abbrev: "STK",
    name: "Stonebridge Kendo Association",
    host: true,
    note: "Host club.",
  },
  { abbrev: "SUM", name: "Summit Kendo Dojo" },
  { abbrev: "THB", name: "Thornbury Kendo Club" },
  { abbrev: "VLE", name: "Valeside Kenyukai" },
  { abbrev: "WLB", name: "Willowbrook University Kendo Club" },
  { abbrev: "WND", name: "Windermere Kendo Kai" },
];
