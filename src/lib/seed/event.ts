import { RANK_VALUE, type PriceItem, type TournamentSettings } from "@/types";

/**
 * A sample event shape and price list.
 *
 * **Every value here is invented.** It is seeded rather than left blank so a
 * fresh install is usable immediately and the gaps are visible — not so the
 * numbers can be trusted. Set your own dates, venues, days and prices in
 * `/admin/config` and `/admin/pricing`, or edit this file before seeding.
 */

export const SEED_YEAR = "2026";

type SeedSettings = Omit<TournamentSettings, "createdAt" | "updatedAt">;

export const SEED_SETTINGS: SeedSettings = {
  year: SEED_YEAR,
  // Sample values. Set these to your own count before opening registration.
  tournamentNumber: 15,
  seminarNumber: 15,

  venues: [
    {
      id: "hall-a",
      name: "Riverside Sports Hall",
      address: "100 Example Road, Springfield"
    },
    {
      id: "hall-b",
      name: "Northgate Community Gym",
      address: "42 Sample Street, Springfield"
    },
  ],

  // Sample days. Replace the dates, venues and hours with your own; the
  // shape is what matters here, not the values.
  days: [
    {
      id: "fri",
      label: "Friday — Welcome Seminar & Jigeiko",
      date: "2026-04-17",
      kind: "seminar",
      venueId: "hall-a",
      doorsOpen: "18:30",
      startsAt: "18:45",
      endsAt: "20:45",
    },
    {
      id: "sat",
      label: "Saturday — Kendo Seminar & Godogeiko",
      date: "2026-04-18",
      kind: "seminar",
      venueId: "hall-b",
      doorsOpen: "08:00",
      startsAt: "09:00",
      endsAt: "16:00",
    },
    {
      id: "sun",
      label: "Sunday — Kendo Tournament",
      date: "2026-04-19",
      kind: "tournament",
      venueId: "hall-b",
      doorsOpen: "07:30",
      startsAt: "08:30",
      endsAt: "18:00",
    },
  ],

  // A cutoff about a fortnight before the event, which is the convention: an
  // age asked "as of" a date near the weekend cannot drift between entry and
  // the day. For a April 13–15 event that is April 1.
  ageCutoffDate: "2026-04-05",

  // The shape a registration form wants, and for a good reason: a youth's
  // exact age decides their division (13 and 15 are different divisions),
  // while an adult's age only decides whether the senior divisions are open.
  // Asking 200 adults for a number to answer a three-outcome question is
  // friction for nothing.
  /*
   * One option per year, not bands.
   *
   * It used to be "9 years and under", each year from 10 to 17, then 18–45,
   * 45+ and 50+. Two problems with that, and the second is the real one.
   *
   * A dropdown of bands makes somebody scroll to find themselves, which on a
   * phone is most of the list. And a band is a *worse answer*: `checkEligibility`
   * treats `minYears === maxYears` as certain and anything wider as uncertain,
   * so an adult picking "18–45" was flagged for an organizer against every
   * division whose floor fell inside it — a 30-year-old was queried against
   * Women's Senior because the band touched 45. An exact age is never ambiguous.
   *
   * The picker is searchable, so ninety-five options cost nothing to use: you
   * type 34 and there it is.
   *
   * **Bands are still supported** and a deployment may configure them. Nothing
   * in `lib/eligibility.ts` changed; this is what the sample offers.
   */
  ageOptions: Array.from({ length: 95 }, (_, i) => {
    const age = 5 + i;
    return {
      id: String(age),
      label: String(age),
      minYears: age,
      maxYears: age,
      order: 10 + i,
    };
  }),

  registrationWindows: [
    {
      id: "regular",
      label: "Regular registration",
      opensAt: "2026-02-03",
      closesAt: "2026-04-04",
      lateFeePerEvent: 0,
      mealsEnabled: true,
      allowedDayIds: ["fri", "sat", "sun"],
    },
    {
      id: "late",
      label: "Late registration",
      opensAt: "2026-04-05",
      closesAt: "2026-04-16",
      // Applied once per chargeable day.
      lateFeePerEvent: 1000,
      // Catering is ordered from the head count at the deadline, so late
      // registrants cannot add meals.
      mealsEnabled: false,
      allowedDayIds: ["fri", "sat", "sun"],
    },
    {
      id: "day-of",
      label: "At the door",
      opensAt: "2026-04-17",
      closesAt: "2026-04-19",
      lateFeePerEvent: 1000,
      mealsEnabled: false,
      // Seminar only. The tournament roster, brackets and shinpan assignments
      // are all fixed by this point.
      allowedDayIds: ["fri", "sat"],
    },
  ],

  hostDojoIds: ["STK", "CDK", "EVU"],
  courts: ["A", "B", "C", "D"],
  activeDayId: null,
  phase: "setup",
  published: {
    participants: false,
    shinpan: false,
    schedule: false,
    brackets: false,
    scores: false,
    results: false,
  },
  contactEmail: "organiser@example.org",
};

/**
 * The sample price list — a plausible weekend, not a real one.
 *
 * **The shape is drawn from real events; the numbers are not anybody's.** Which
 * days a weekend sells, which of them carry a youth rate, and which need a half
 * day are facts about how taikai are actually run. The amounts are deliberately
 * *not* a real club's: a sample is read as a suggestion whether or not it is
 * offered as one, and one priced off a hall with a donated venue would leave
 * the next organizer short on the hire.
 *
 * **There is no all-days bundle any more.** See `seminar-and-tournament`.
 */
export const SEED_PRICE_ITEMS: PriceItem[] = [
  /**
   * Two days, not three, and that is the whole change.
   *
   * A bundle covering the entire weekend prices the examination day into a
   * package with the seminar and the tournament, and the examination is not
   * that kind of thing: a candidate pays for the day *and* a fee for the grade
   * — see the `shinsa` items — and folding the day into a bundle makes the
   * total somebody actually owes depend on which of two overlapping products
   * they happened to tick. Worse, it sells the exam day to the 190 people who
   * are not sitting an exam.
   *
   * So the bundle is the two days everybody buys together: the seminar and the
   * tournament. It is a real saving over the two day passes, which is the only
   * thing that makes a bundle worth having, and the examination keeps its own
   * pricing entirely separate.
   *
   * `dayIds` names this sample's own Saturday and Sunday. A weekend shaped
   * differently renames them; `chooseDayItems` only cares that the days a
   * bundle names are the days somebody is attending.
   */
  {
    id: "seminar-and-tournament",
    label: "Seminar and tournament",
    kind: "bundle",
    amountCents: 14_000,
    // Saturday has no youth rate — see the note on `day-sat` — so this is the
    // full seminar plus the youth tournament, less the same $20 the adult
    // bundle saves.
    youthAmountCents: 11_500,
    youthMaxAge: 15,
    dayIds: ["sat", "sun"],
    active: true,
    order: 10,
  },
  {
    id: "day-fri",
    label: "Friday seminar and joint practice",
    kind: "event-day",
    amountCents: 4_000,
    dayIds: ["fri"],
    active: true,
    order: 20,
  },
  /**
   * **No youth rate, and that is a correction rather than an omission.**
   *
   * This carried a youth rate once, and it was a misreading: the cheaper lines
   * it was inferred from were *half days*, not youth places, and youths of
   * every age appear on the full-day price. Left in, a twelve-year- old's full
   * Saturday would have cost exactly what an adult pays for half of one.
   *
   * The rule settled with the organizer: **no youth rate on any seminar.**
   * Friday has never had one either. Youth rates live on the tournament day
   * and on the bundle that contains it.
   */
  {
    id: "day-sat",
    label: "Saturday seminar and joint practice",
    kind: "event-day",
    amountCents: 7_500,
    dayIds: ["sat"],
    active: true,
    order: 30,
  },
  /**
   * The half day, which a price list of whole days cannot express.
   *
   * A second `event-day` item on the same day, not an option on the one above:
   * `surchargeCents` is validated non-negative, so an option would force the
   * list price down to $25 with the full day as a +$25 surcharge, and
   * `dayAttendance` buckets attendance by price item — two items split Saturday
   * whole-against-half on the dashboard with no code at all.
   *
   * **It is the afternoon**, which is a label rather than a stored field:
   * nothing downstream uses which half, and a field nobody reads goes stale.
   * `order` puts it below the full day, which is what makes the full day this
   * day's default — see `defaultDayItem`.
   */
  {
    id: "day-sat-half",
    label: "Saturday seminar — afternoon only",
    kind: "event-day",
    // Deliberately more than half the full day: a half day that costs half is
    // a full day nobody needs to buy.
    amountCents: 4_500,
    dayIds: ["sat"],
    active: true,
    order: 35,
  },
  {
    id: "day-sun",
    label: "Sunday tournament",
    kind: "event-day",
    amountCents: 8_500,
    youthAmountCents: 6_000,
    youthMaxAge: 15,
    dayIds: ["sun"],
    active: true,
    order: 40,
  },
  {
    id: "meal-fri-dinner",
    label: "Friday dinner",
    kind: "meal",
    amountCents: 5_000,
    dayIds: ["fri"],
    active: true,
    order: 50,
  },
  // The meal names stay generic. A real one might read "Saturday lunch (banh mi)" and
  // "Sunday lunch (bento)", but the caterer is chosen each year and the label
  // is what a registrant sees on their receipt — a receipt that promises banh
  // mi is a promise. What is actually being served belongs in the options
  // below, which are editable on the Prices screen.
  {
    id: "meal-sat-lunch",
    label: "Saturday lunch",
    kind: "meal",
    amountCents: 2_000,
    dayIds: ["sat"],
    options: [
      { id: "grilled-chicken", label: "Grilled chicken", surchargeCents: 0 },
      { id: "grilled-beef", label: "Grilled beef", surchargeCents: 0 },
    ],
    active: true,
    order: 60,
  },
  {
    id: "meal-sat-dinner",
    label: "Saturday dinner",
    kind: "meal",
    amountCents: 5_000,
    dayIds: ["sat"],
    active: true,
    order: 70,
  },
  {
    id: "meal-sun-lunch",
    label: "Sunday lunch",
    kind: "meal",
    amountCents: 2_000,
    dayIds: ["sun"],
    options: [
      { id: "chicken", label: "Chicken", surchargeCents: 0 },
      { id: "beef", label: "Beef", surchargeCents: 0 },
      { id: "salmon", label: "Salmon", surchargeCents: 0 },
    ],
    active: true,
    order: 80,
  },
  // **There is no Sunday dinner price item, and that is the answer rather than
  // an omission.** One used to be seeded here, inactive, with a $4,000 guess
  // carried from the Saturday one, on the reasoning that turning it on should
  // be a switch rather than a conversation. The organizer settled it on
  // 2026-08-09: *"Sun dinner has no price and is only available for certain
  // dojos (who help organize)"*. It is the organizers' dinner, it is never
  // sold, and the app already models it properly — `VolunteerAnswers.
  // organizerDinner` is a yes/no/maybe that the registration form asks of
  // host-dojo members only, and `/admin/meals` reads it. A priced item sitting
  // here switched off is an invitation to sell something that does not exist.
];

/**
 * 7 Dan and above are guests. Everyone else pays.
 *
 * A form that also waived payment for a 6 Dan holding a shogo title is the
 * tempting alternative, and this is deliberately not it: the line is the grade
 * alone, so a 6 Dan pays and Renshi, Kyoshi or Hanshi does not alter that.
 *
 * `titledMinRankValue` is therefore left unset rather than deleted from the
 * model — the mechanism survives in case a later year wants the old rule, and
 * it is editable in Configuration.
 */
export const SEED_FEE_WAIVER = {
  enabled: true,
  // Stated rather than left to the default, so a fresh year says what it means.
  includesMeals: true,
  minRankValue: RANK_VALUE["7-dan"],
  note: "7 Dan and above are guests of the tournament — entry and meals. 6 Dan pays, shogo title or not.",
};
