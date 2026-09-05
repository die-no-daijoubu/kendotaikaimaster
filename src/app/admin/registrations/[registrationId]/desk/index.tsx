"use client";

/**
 * The registration desk: everything the people at the door do to one entry.
 *
 * A barrel. `desk.tsx` was split into this directory on
 * 2026-09-02, having grown past the point where it could be read or edited
 * cheaply; re-exporting its surface from here leaves every importer unchanged.
 * Helpers that had to become `export`ed so the pieces could see each other are
 * deliberately not re-exported — the module's API is what it always was.
 */

export {
  RegistrationDesk,
} from "./desk";
export type {
  DeskDojo,
  DeskWindow,
} from "./desk";
