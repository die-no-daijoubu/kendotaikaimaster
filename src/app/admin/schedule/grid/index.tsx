"use client";

/**
 * The schedule grid: the day laid out court by court.
 *
 * A barrel. `grid.tsx` was split into this directory on
 * 2026-09-02, having grown past the point where it could be read or edited
 * cheaply; re-exporting its surface from here leaves every importer unchanged.
 * Helpers that had to become `export`ed so the pieces could see each other are
 * deliberately not re-exported — the module's API is what it always was.
 */

export {
  Grid,
} from "./grid";
