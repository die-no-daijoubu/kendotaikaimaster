import type { StaffRole } from "@/types";

/**
 * The organizer app's navigation — and, deliberately, its permissions
 * documentation.
 *
 * `/admin/info` renders this same array as the permissions matrix, so the
 * documented access rules cannot drift from the enforced ones: adding a page
 * here is what puts it in both the sidebar and the matrix. (The actual
 * enforcement is still the `require*()` guard inside each route — this
 * controls what is *shown*.)
 *
 * `status: "planned"` renders greyed and unclickable. Listing unbuilt pages is
 * intentional: an organizer opening the app in August should be able to see
 * what is coming without asking.
 */

export type NavStatus = "live" | "planned";

export interface NavItem {
  title: string;
  href: string;
  /** Lucide icon name, resolved in the sidebar. */
  icon: string;
  minimumRole: StaffRole;
  status: NavStatus;
  /** Shown in the System Info matrix, not the sidebar. */
  description: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      {
        title: "Dashboard",
        href: "/admin",
        icon: "LayoutDashboard",
        minimumRole: "viewer",
        status: "live",
        description:
          "Where the tournament stands. Money in hand after processor fees, with what was collected beneath it. Entrant, team and referee counts. Head counts per day and per meal sitting, entries per division, what is waiting on somebody, and a table of every club with what they have entered.",
      },
    ],
  },
  {
    label: "Registration",
    items: [
      {
        title: "Registrations",
        href: "/admin/registrations",
        icon: "ClipboardList",
        minimumRole: "admin",
        status: "live",
        description:
          "Every participant, filterable by club, division, day and what they still owe. Selecting a name opens that person's desk: days, meals, divisions, club, team, and whether they are competing or here to referee or help. Editing works after registration closes; adding something no longer on sale needs a reason, which is recorded. Register at the door takes a walk-up, prices it against a named window, and records a paper waiver. Export CSV downloads whatever is filtered.",
      },
      {
        title: "Dojos",
        href: "/admin/dojos",
        icon: "Building2",
        minimumRole: "admin",
        status: "live",
        description:
          "Club records, and the contacts who may open that club's roster portal. A contact signs in with the address listed here, so removing one ends their access. A contact suggested by a registrant appears as a review queue rather than an automatic grant. Export CSV downloads one row per club with an entrant.",
      },
      {
        title: "Teams",
        href: "/admin/teams",
        icon: "Users",
        minimumRole: "admin",
        status: "live",
        description:
          "Teams by division, and the spare players across every club that mixed teams are built from. New team turns a club's spares into a team; Fill teams does a whole division at once. Membership only — the fighting order is set on the day. A club contact can build their own club's teams from the roster portal.",
      },
      {
        title: "Meals",
        href: "/admin/meals",
        icon: "UtensilsCrossed",
        minimumRole: "viewer",
        status: "live",
        description:
          "Every meal ordered, totalled for whoever runs catering: the grand total per day, then the sensei table, then every club. Head count is people and portions are servings, so somebody taking two dishes is one head and two portions. An age-priced item splits adult from child. Print by dojo gives one sheet per day with a tick box per name.",
      },
    ],
  },
  {
    label: "Tournament setup",
    items: [
      {
        title: "Configuration",
        href: "/admin/config",
        icon: "SlidersHorizontal",
        minimumRole: "admin",
        status: "live",
        description:
          "The event itself: days and their dates, venues, hotels, the age question, registration windows, and the rules and instructions printed on the public page. Changes take effect immediately.",
      },
      {
        title: "Prices",
        href: "/admin/pricing",
        icon: "Receipt",
        minimumRole: "admin",
        status: "live",
        description:
          "Day passes, bundles, meals and exam fees. An item can carry a youth rate with its own age cutoff. The fee waiver comps entrants at or above a grade, plus named guests. Worked examples show what a typical entry comes to.",
      },
      {
        title: "Divisions",
        href: "/admin/divisions",
        icon: "LayoutList",
        minimumRole: "admin",
        status: "live",
        description:
          "Every division: who may enter it, how long its matches run, and what shape its bracket takes. A division can be merged into another or cancelled after registration closes, which reassigns or releases its entrants and tells them.",
      },
      {
        title: "Schedule",
        href: "/admin/schedule",
        icon: "CalendarClock",
        minimumRole: "admin",
        status: "live",
        description:
          "Which divisions run on which court, in what order. The order carries no clock times: start times are projected from the first match of the day and how long each division is expected to take, and are re-projected from real match times as the day runs. Breaks and a finals row are placed in the order.",
      },
      {
        title: "Shinpan",
        href: "/admin/shinpan",
        icon: "Gavel",
        minimumRole: "admin",
        status: "live",
        description:
          "The referee list, derived from the registrations at or above a grade you set. Assign referees to courts and see the balance across them. Reports anybody scheduled to referee a division they are competing in.",
      },
    ],
  },
  {
    label: "Day of",
    items: [
      {
        title: "Check-in",
        href: "/admin/check-in",
        icon: "ScanLine",
        minimumRole: "viewer",
        status: "live",
        description:
          "A door for each day and each meal sitting. Tick people in one at a time or a whole club at once. Works on a phone, and every tick records who made it so it can be undone.",
      },
      {
        title: "Brackets",
        href: "/admin/brackets",
        icon: "GitFork",
        minimumRole: "admin",
        status: "live",
        description:
          "Draw a division, or every ready division at once. Sheets can be edited by hand, published one at a time, and printed. A division can be taken offline to run on paper.",
      },
      {
        title: "Match Board",
        href: "/admin/matches",
        icon: "Swords",
        minimumRole: "admin",
        status: "live",
        description:
          "Every match in the tournament, by court and in calling order. Set a result directly, move a match to another court, or reopen one. Overrides are recorded and shown.",
      },
      {
        title: "Results",
        href: "/admin/results",
        icon: "Trophy",
        minimumRole: "admin",
        status: "live",
        description:
          "Placings per division, first through third, taken from the scored matches. Special awards are added by hand. Publishing puts them on the public results page.",
      },
      {
        title: "Score a Court",
        href: "/score",
        icon: "Tally4",
        minimumRole: "staff",
        status: "live",
        description:
          "One court at a time. Records each strike as it is called, with the position for team matches, and advances the bracket when a match ends.",
      },
    ],
  },
  {
    label: "Print",
    items: [
      {
        title: "Print exports",
        href: "/print",
        icon: "Printer",
        minimumRole: "admin",
        status: "live",
        description:
          "Letter-size pages in plain black on white: participants by club, referees by court, the schedule, bracket sheets, meal sheets and exam candidates.",
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        title: "Settings",
        href: "/admin/settings",
        icon: "Settings",
        minimumRole: "admin",
        status: "live",
        description:
          "Which event the app is working on, what the public can see, and closing an event out. Each public page is published separately.",
      },
      {
        title: "Users",
        href: "/admin/users",
        icon: "ShieldCheck",
        minimumRole: "admin",
        status: "live",
        description:
          "Who can sign in to the organizer app, and at what role. An account is created from an address and takes effect when that person signs in with Google. Deactivating keeps the record and the history; removing does not.",
      },
      {
        title: "Changelog",
        href: "/admin/changelog",
        icon: "History",
        minimumRole: "admin",
        status: "live",
        description:
          "Every change made in the organizer app, with who made it, when, and what changed. Filterable by person, by screen and by date.",
      },
      {
        title: "System info",
        href: "/admin/info",
        icon: "Info",
        minimumRole: "admin",
        status: "live",
        description:
          "What the app does, which role can open which screen, where the data is stored, and what sends an email.",
      },
    ],
  },
];
