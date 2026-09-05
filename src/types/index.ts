/**
 * The tournament data model.
 *
 * Written before any UI, on purpose. Two rules
 * govern everything in this file:
 *
 * 1. **Calendar dates are `"YYYY-MM-DD"` strings, never `Date` or `Timestamp`.**
 *    `new Date("2026-04-19")` parses as UTC midnight and renders as Nov 14 in
 *    Eastern time. Split and reconstruct manually. Only true instants
 *    (`createdAt`, a payment capture) use an ISO timestamp string.
 *
 * 2. **Money is integer cents.** Never a float, never a formatted string. A
 *    registration fee that is off by a penny because of binary floating point
 *    is a real support ticket.
 *
 * Firestore rejects `undefined` at any depth, so optional fields must be
 * *omitted* rather than set to `undefined` when writing. Build objects
 * correctly rather than relying on a strip pass.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Primitives
// ─────────────────────────────────────────────────────────────────────────────

export * from "./primitives";
export * from "./identity";
export * from "./ranks";
export * from "./shinsa";
export * from "./event";
export * from "./pricing";
export * from "./dojos";
export * from "./divisions";
export * from "./registration";
export * from "./brackets";
export * from "./matches";
export * from "./operations";
