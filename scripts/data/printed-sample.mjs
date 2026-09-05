/**
 * A real tournament's printed draws, transcribed line by line — anonymised.
 *
 * Sample data, kept because it is the only thing that can catch a whole class
 * of bug. The names are invented; the *shapes* are not. They were read off the
 * pages competitors actually held, which is what makes them worth having: a
 * generator checked only against its own output is checked against nothing.
 *
 * **Why a transcription and not a rule.** Printed sheets disagree with each
 * other. Two divisions here are both ten people in a sixteen-line bracket and
 * place their byes differently; one court fights four first-round matches where
 * a spread-the-byes draw of nine fights one. No generator reproduces all nine
 * sheets, so this year is data and the generator is left alone.
 *
 * **Two fields, one of them redundant on purpose.**
 *
 *   - `lines` is the sheet top to bottom, one entry per line of the bracket,
 *     `null` where the page prints nothing. Its length is the bracket size — a
 *     power of two — and it is what the draw is rebuilt from.
 *   - `matches` is the numbered list the page prints at the junctions, red
 *     first, `"w4"` meaning the winner of printed match 4. Nothing reads it to
 *     draw anything: `verify:brackets` checks that `lines` *produces* it. A
 *     mis-read bye is the transcription error most likely to happen and the one
 *     that changes who fights whom, and this is what catches it.
 *
 * Replace this file with your own year's sheets if you want the same guarantee
 * against your own draws; delete it and the `PRINTED_SAMPLE` checks in
 * `verify-brackets.mjs` if you do not.
 */

/** A bye — a line the page leaves empty. */
const _ = null;

/**
 * A match the page names instead of numbering.
 *
 * Every program page numbers its junctions except the last one, which reads
 * "Final" — and on the split divisions the cross-court semifinals, which read
 * "SF 1" and "SF 2" and are not transcribed at all because the draw produces
 * them. A number here would be one this transcription invented, and the
 * running order it feeds would then print it.
 */
const FINAL = "Final";

export const PRINTED_SAMPLE = {
  "mens-kyu": {
    page: "14.png",
    splits: {
      // Program: "Avery Abbott", "Blake Northrop".
      A: {
        lines: [
          "Finley Prescott", _, "Gray Delacroix", _,
          "Harper Quill", "Indigo Eastwood", "Jordan Radcliffe", _,
          "Kai Fitzgerald", _, "Logan Sinclair", "Marlow Grimsby",
          "Noel Thorne", "Oakley Hawthorne", "Parker Ulverston", _,
        ],
        matches: [
          [1, "Harper Quill", "Indigo Eastwood"],
          [2, "Logan Sinclair", "Marlow Grimsby"],
          [3, "Noel Thorne", "Oakley Hawthorne"],
          [4, "Finley Prescott", "Gray Delacroix"],
          [5, "w1", "Jordan Radcliffe"],
          [6, "Kai Fitzgerald", "w2"],
          [7, "w3", "Parker Ulverston"],
          [8, "w4", "w5"],
          [9, "w6", "w7"],
          [10, "w8", "w9"],
        ],
      },
      B: {
        lines: [
          "Quinn Ingram", _, "Reese Vandermeer", _,
          "Sage Jennings", "Tatum Westbrook", "Umber Kirkland", _,
          "Vale Yates", _, "Wren Larkspur", "Yuki Zabriskie",
          "Zephyr Merrick", "Arden Ashford", "Briar Nightingale", _,
        ],
        matches: [
          [1, "Sage Jennings", "Tatum Westbrook"],
          [2, "Wren Larkspur", "Yuki Zabriskie"],
          [3, "Zephyr Merrick", "Arden Ashford"],
          [4, "Quinn Ingram", "Reese Vandermeer"],
          [5, "w1", "Umber Kirkland"],
          [6, "Vale Yates", "w2"],
          [7, "w3", "Briar Nightingale"],
          [8, "w4", "w5"],
          [9, "w6", "w7"],
          [10, "w8", "w9"],
        ],
      },
    },
  },

  "mens-1-2-dan": {
    page: "14.png",
    splits: {
      A: {
        lines: [
          "Cedar Bexley", _, "Dakota Oakhurst", "Emery Cromwell",
          "Flynn Pemberton", "Georgie Danforth", "Hollis Quimby", "Ira Ellsworth",
          "Juno Ravenscroft", _, "Keaton Fairbanks", "Lennox Sterling",
          "Micah Garrison", "Nova Tremaine", "Orion Halloway", _,
        ],
        matches: [
          [1, "Dakota Oakhurst", "Emery Cromwell"],
          [2, "Flynn Pemberton", "Georgie Danforth"],
          [3, "Hollis Quimby", "Ira Ellsworth"],
          [4, "Keaton Fairbanks", "Lennox Sterling"],
          [5, "Micah Garrison", "Nova Tremaine"],
          [6, "Cedar Bexley", "w1"],
          [7, "w2", "w3"],
          [8, "Juno Ravenscroft", "w4"],
          [9, "w5", "Orion Halloway"],
          [10, "w6", "w7"],
          [11, "w8", "w9"],
          [FINAL, "w10", "w11"],
        ],
      },
      // Program: "Casey Braddock".
      B: {
        lines: [
          "Payton Underhill", _, "Rowan Ivers", "Sawyer Vance",
          "Teagan Jessup", "Vesper Whitlock", "Wilder Kingsley", "Xen Yorke",
          "Yarrow Lockhart", "Zola Ziegler", "Ash Montrose", "Bay Abbott",
          "Clove Northrop", "Dove Braddock", "Echo Ollivander", _,
        ],
        matches: [
          [1, "Rowan Ivers", "Sawyer Vance"],
          [2, "Teagan Jessup", "Vesper Whitlock"],
          [3, "Wilder Kingsley", "Xen Yorke"],
          [4, "Yarrow Lockhart", "Zola Ziegler"],
          [5, "Ash Montrose", "Bay Abbott"],
          [6, "Clove Northrop", "Dove Braddock"],
          [7, "Payton Underhill", "w1"],
          [8, "w2", "w3"],
          [9, "w4", "w5"],
          [10, "w6", "Echo Ollivander"],
          [11, "w7", "w8"],
          [12, "w9", "w10"],
          [13, "w11", "w12"],
        ],
      },
    },
  },

  "mens-3-dan": {
    page: "17.png",
    splits: {
      A: {
        lines: [
          "Fern Calloway", "Gale Prescott", "Avery Delacroix", "Blake Quill",
          "Casey Eastwood", "Devon Radcliffe", "Ellis Fitzgerald", "Finley Sinclair",
          "Gray Grimsby", "Harper Thorne", "Indigo Hawthorne", "Jordan Ulverston",
          "Kai Ingram", "Logan Vandermeer", "Marlow Jennings", "Noel Westbrook",
        ],
        matches: [
          [1, "Fern Calloway", "Gale Prescott"],
          [2, "Avery Delacroix", "Blake Quill"],
          [3, "Casey Eastwood", "Devon Radcliffe"],
          [4, "Ellis Fitzgerald", "Finley Sinclair"],
          [5, "Gray Grimsby", "Harper Thorne"],
          [6, "Indigo Hawthorne", "Jordan Ulverston"],
          [7, "Kai Ingram", "Logan Vandermeer"],
          [8, "Marlow Jennings", "Noel Westbrook"],
          [9, "w1", "w2"],
          [10, "w3", "w4"],
          [11, "w5", "w6"],
          [12, "w7", "w8"],
          [13, "w9", "w10"],
          [14, "w11", "w12"],
          [FINAL, "w13", "w14"],
        ],
      },
    },
  },

  "mens-senior": {
    page: "17.png",
    // One bracket of 21 on court B, printed as a left half of eleven and a
    // right half of ten meeting in the final. The numbering runs across both.
    splits: {
      A: {
        lines: [
          "Oakley Kirkland", _, "Parker Yates", _,
          "Quinn Larkspur", "Reese Zabriskie", "Sage Merrick", _,
          "Tatum Ashford", _, "Umber Nightingale", "Vale Bexley",
          "Wren Oakhurst", "Yuki Cromwell", "Zephyr Pemberton", _,
          "Arden Danforth", "Briar Quimby", "Cedar Ellsworth", _,
          "Dakota Ravenscroft", "Emery Fairbanks", _, _,
          "Flynn Sterling", "Georgie Garrison", _, _,
          "Hollis Tremaine", "Ira Halloway", "Juno Underhill", _,
        ],
        matches: [
          [1, "Quinn Larkspur", "Reese Zabriskie"],
          [2, "Umber Nightingale", "Vale Bexley"],
          [3, "Wren Oakhurst", "Yuki Cromwell"],
          [4, "Oakley Kirkland", "Parker Yates"],
          [5, "w1", "Sage Merrick"],
          [6, "Tatum Ashford", "w2"],
          [7, "w3", "Zephyr Pemberton"],
          [8, "w4", "w5"],
          [9, "w6", "w7"],
          [10, "w8", "w9"],
          [11, "w13", "Cedar Ellsworth"],
          [12, "Hollis Tremaine", "Ira Halloway"],
          [13, "Arden Danforth", "Briar Quimby"],
          [14, "Dakota Ravenscroft", "Emery Fairbanks"],
          [15, "Flynn Sterling", "Georgie Garrison"],
          [16, "w12", "Juno Underhill"],
          [17, "w11", "w14"],
          [18, "w15", "w16"],
          [19, "w17", "w18"],
          [FINAL, "w10", "w19"],
        ],
      },
    },
  },

  "mens-4-dan-and-above": {
    page: "18.png",
    splits: {
      A: {
        lines: [
          "Keaton Ivers", _, "Lennox Vance", "Micah Jessup",
          "Nova Whitlock", "Orion Kingsley", _, _,
          "Payton Yorke", "Rowan Lockhart", _, _,
          "Sawyer Ziegler", "Teagan Montrose", "Vesper Abbott", _,
        ],
        matches: [
          [1, "Lennox Vance", "Micah Jessup"],
          [2, "Sawyer Ziegler", "Teagan Montrose"],
          [3, "Keaton Ivers", "w1"],
          [4, "Nova Whitlock", "Orion Kingsley"],
          [5, "Payton Yorke", "Rowan Lockhart"],
          [6, "w2", "Vesper Abbott"],
          [7, "w3", "w4"],
          [8, "w5", "w6"],
          [9, "w7", "w8"],
        ],
      },
      B: {
        lines: [
          "Wilder Northrop", _, "Xen Braddock", "Yarrow Ollivander",
          "Zola Calloway", "Ash Prescott", _, _,
          "Bay Delacroix", "Clove Quill", _, _,
          "Dove Eastwood", "Echo Radcliffe", "Fern Fitzgerald", _,
        ],
        matches: [
          [1, "Xen Braddock", "Yarrow Ollivander"],
          [2, "Dove Eastwood", "Echo Radcliffe"],
          [3, "Wilder Northrop", "w1"],
          [4, "Zola Calloway", "Ash Prescott"],
          [5, "Bay Delacroix", "Clove Quill"],
          [6, "w2", "Fern Fitzgerald"],
          [7, "w3", "w4"],
          [8, "w5", "w6"],
          [9, "w7", "w8"],
        ],
      },
      C: {
        lines: [
          "Gale Sinclair", _, "Avery Grimsby", _,
          "Blake Thorne", "Casey Hawthorne", "Devon Ulverston", _,
          "Ellis Ingram", _, "Finley Vandermeer", "Gray Jennings",
          "Harper Westbrook", "Indigo Kirkland", "Jordan Yates", _,
        ],
        matches: [
          [1, "Blake Thorne", "Casey Hawthorne"],
          [2, "Finley Vandermeer", "Gray Jennings"],
          [3, "Harper Westbrook", "Indigo Kirkland"],
          [4, "Gale Sinclair", "Avery Grimsby"],
          [5, "w1", "Devon Ulverston"],
          [6, "Ellis Ingram", "w2"],
          [7, "w3", "Jordan Yates"],
          [8, "w4", "w5"],
          [9, "w6", "w7"],
          [10, "w8", "w9"],
        ],
      },
      D: {
        lines: [
          "Kai Larkspur", _, "Logan Zabriskie", "Marlow Merrick",
          "Noel Ashford", "Oakley Nightingale", _, _,
          "Parker Bexley", "Quinn Oakhurst", _, _,
          "Reese Cromwell", "Sage Pemberton", "Tatum Danforth", _,
        ],
        matches: [
          [1, "Logan Zabriskie", "Marlow Merrick"],
          [2, "Reese Cromwell", "Sage Pemberton"],
          [3, "Kai Larkspur", "w1"],
          [4, "Noel Ashford", "Oakley Nightingale"],
          [5, "Parker Bexley", "Quinn Oakhurst"],
          [6, "w2", "Tatum Danforth"],
          [7, "w3", "w4"],
          [8, "w5", "w6"],
          [9, "w7", "w8"],
        ],
      },
    },
  },

  "womens-1-2-dan": {
    page: "15.png",
    splits: {
      A: {
        lines: [
          "Umber Quimby", _, "Vale Ellsworth", "Wren Ravenscroft",
          "Yuki Fairbanks", "Zephyr Sterling", "Arden Garrison", "Briar Tremaine",
          "Cedar Halloway", _, "Dakota Underhill", "Emery Ivers",
          "Flynn Vance", "Georgie Jessup", "Hollis Whitlock", _,
        ],
        matches: [
          [1, "Vale Ellsworth", "Wren Ravenscroft"],
          [2, "Yuki Fairbanks", "Zephyr Sterling"],
          [3, "Arden Garrison", "Briar Tremaine"],
          [4, "Dakota Underhill", "Emery Ivers"],
          [5, "Flynn Vance", "Georgie Jessup"],
          [6, "Umber Quimby", "w1"],
          [7, "w2", "w3"],
          [8, "Cedar Halloway", "w4"],
          [9, "w5", "Hollis Whitlock"],
          [10, "w6", "w7"],
          [11, "w8", "w9"],
          [12, "w10", "w11"],
        ],
      },
    },
  },

  "womens-3-dan-and-above": {
    page: "v3  Women's Senior.png",
    splits: {
      A: {
        lines: [
          "Ira Kingsley", _, "Juno Yorke", "Keaton Lockhart",
          "Lennox Ziegler", "Micah Montrose", "Nova Abbott", _,
          "Orion Northrop", _, "Payton Braddock", "Rowan Ollivander",
          "Sawyer Calloway", "Teagan Prescott", "Vesper Delacroix", _,
        ],
        matches: [
          [1, "Juno Yorke", "Keaton Lockhart"],
          [2, "Lennox Ziegler", "Micah Montrose"],
          [3, "Payton Braddock", "Rowan Ollivander"],
          [4, "Sawyer Calloway", "Teagan Prescott"],
          [5, "Ira Kingsley", "w1"],
          [6, "w2", "Nova Abbott"],
          [7, "Orion Northrop", "w3"],
          [8, "w4", "Vesper Delacroix"],
          [9, "w5", "w6"],
          [10, "w7", "w8"],
          [FINAL, "w9", "w10"],
        ],
      },
    },
  },

  // The one youth division here, and only because it is one match: `13.png`
  // prints CDK on the upper line and the BAY/CDK/AKC mix beneath it, which
  // makes CDK red. The other five youth divisions were published before any of
  // this and are left alone.
  "senior-youth-teams": {
    page: "13.png",
    splits: {
      A: {
        lines: ["Wilder Quill", "Xen Eastwood"],
        // The page gives its one junction no number, only "Yarrow Radcliffe".
        matches: [[FINAL, "Wilder Quill", "Xen Eastwood"]],
      },
    },
  },

  teams: {
    page: "19.png",
    // Program: "Devon Ollivander", "Ellis Calloway".
    splits: {
      A: {
        lines: [
          "Zola Fitzgerald", "Ash Sinclair", "Bay Grimsby", "Clove Thorne",
          "Dove Hawthorne", "Echo Ulverston", "Fern Ingram", "Gale Vandermeer",
        ],
        matches: [
          [1, "Zola Fitzgerald", "Ash Sinclair"],
          [2, "Bay Grimsby", "Clove Thorne"],
          [3, "Dove Hawthorne", "Echo Ulverston"],
          [4, "Fern Ingram", "Gale Vandermeer"],
          [5, "w1", "w2"],
          [6, "w3", "w4"],
          [7, "w5", "w6"],
        ],
      },
      B: {
        lines: [
          "Avery Jennings", "Blake Westbrook", "Casey Kirkland", "Devon Yates",
          "Ellis Larkspur", "Finley Zabriskie", "Gray Merrick", "Harper Ashford",
        ],
        matches: [
          [1, "Avery Jennings", "Blake Westbrook"],
          [2, "Casey Kirkland", "Devon Yates"],
          [3, "Ellis Larkspur", "Finley Zabriskie"],
          [4, "Gray Merrick", "Harper Ashford"],
          [5, "w1", "w2"],
          [6, "w3", "w4"],
          [7, "w5", "w6"],
        ],
      },
      C: {
        lines: [
          "Indigo Nightingale", "Jordan Bexley", "Kai Oakhurst", "Logan Cromwell",
          _, _, _, _,
          "Marlow Pemberton", "Noel Danforth", _, _,
          "Oakley Quimby", "Parker Ellsworth", "Quinn Ravenscroft", _,
        ],
        matches: [
          [1, "Oakley Quimby", "Parker Ellsworth"],
          [2, "Indigo Nightingale", "Jordan Bexley"],
          [3, "Kai Oakhurst", "Logan Cromwell"],
          [4, "Marlow Pemberton", "Noel Danforth"],
          [5, "w1", "Quinn Ravenscroft"],
          [6, "w2", "w3"],
          [7, "w4", "w5"],
          [8, "w6", "w7"],
        ],
      },
      D: {
        lines: [
          "Wilder Quill", "Reese Fairbanks", "Sage Sterling", "Tatum Garrison",
          "Umber Tremaine", "Vale Halloway", "Wren Underhill", "Yuki Ivers",
        ],
        matches: [
          [1, "Wilder Quill", "Reese Fairbanks"],
          [2, "Sage Sterling", "Tatum Garrison"],
          [3, "Umber Tremaine", "Vale Halloway"],
          [4, "Wren Underhill", "Yuki Ivers"],
          [5, "w1", "w2"],
          [6, "w3", "w4"],
          [7, "w5", "w6"],
        ],
      },
    },
  },
};

/**
 * The two seeded divisions' seeding matches, red first.
 *
 * Both are a **ring** rather than a round-robin: each of the five meets two
 * neighbours, so five matches decide the table where everybody-meets-everybody
 * would take ten. `SeededFormat.seedingMatches` has no generator for that shape
 * and `"manual"` is the setting that says *listed by hand*. This is the listing
 * it refers to, and `format` is the shape each division is put on to hold it —
 * written whole, because both documents still carried keys from formats they
 * used to be.
 *
 * The knockout above the table is the same on both pages and is generated, not
 * transcribed: SF1 is seed 1 v 4, SF2 is 3 v 2, then the final.
 */
export const PRINTED_SAMPLE_SEEDING = {
  "womens-kyu": {
    page: "15.png",
    format: {
      type: "seeded",
      court: "Zephyr Vance",
      seedingMatches: "manual",
      seedCount: 4,
      finalStage: "inline",
    },
    matches: [
      [1, "Arden Jessup", "Briar Whitlock"],
      [2, "Cedar Kingsley", "Dakota Yorke"],
      [3, "Emery Lockhart", "Arden Jessup"],
      [4, "Cedar Kingsley", "Briar Whitlock"],
      [5, "Emery Lockhart", "Dakota Yorke"],
    ],
  },

  // The page's own note: "Flynn Ziegler"
  // — which is `end-of-tournament`, and why this division's final is on court A
  // where its seeding matches are on C. Program: "Georgie Montrose" in the
  // seeding-results table and "Hollis Abbott" in the matches above it; the app's
  // spelling is the registration's.
  "womens-senior": {
    page: "v3  Women's Senior.png",
    format: {
      type: "seeded",
      court: "Zephyr Vance",
      seedingMatches: "manual",
      seedCount: 4,
      finalStage: "end-of-tournament",
    },
    matches: [
      [1, "Ira Northrop", "Juno Braddock"],
      [2, "Keaton Ollivander", "Lennox Calloway"],
      [3, "Micah Prescott", "Ira Northrop"],
      [4, "Keaton Ollivander", "Juno Braddock"],
      [5, "Micah Prescott", "Lennox Calloway"],
    ],
  },
};
