/**
 * The tournament-day engine: everything that decides a draw, a result, a
 * running order or a printed name, with no server behind it.
 *
 * A front door, and only that. Every module below is already pure — no
 * React, no Firebase, no DOM — and already imports nothing but the type
 * vocabulary and each other. What this file adds is one place a developer
 * can import from, and one place `npm run verify:engine` can start walking
 * from to prove that nothing reachable from here needs a server. A module
 * that ever picks up a Firebase import stops being reachable from this file
 * the same day, because that check fails.
 *
 * It re-exports exactly what each module exports and nothing more. Widening
 * a module's API to make it available here is a change nobody asked for.
 */
export * from "@/lib/brackets";
export * from "@/lib/scoring";
export * from "@/lib/standings";
export * from "@/lib/schedule";
export * from "@/lib/schedule-plan";
export * from "@/lib/schedule-grid";
export * from "@/lib/schedule-rules";
export * from "@/lib/schedule-day";
export * from "@/lib/shinpan";
export * from "@/lib/lineups";
export * from "@/lib/publication";
export * from "@/lib/court-queue";
export * from "@/lib/score-sheet";
export * from "@/lib/match-time";
export * from "@/lib/board-clock";
export * from "@/lib/courts";
export * from "@/lib/divisions";
export * from "@/lib/ranks";
export * from "@/lib/names";
export * from "@/lib/prior-placings";
export * from "@/lib/workbook";
