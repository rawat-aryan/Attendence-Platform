/** The append-only correction rule, for the browser.
 *
 *  Mirrors `RosterMarkRules` in mobile/shared (commonMain/domain/Roster.kt) —
 *  the two surfaces must agree, because they write to the same event log.
 *  A mark is only ever a *new* event; re-marking somebody to a different state
 *  is a correction (`is_override = true`), never a mutation of the first one.
 *
 *  Pure, so it can be checked without a network or a database.
 */

import type { Direction } from "./api";

/** True when tapping [next] changes anything worth writing an event for. */
export const shouldRecord = (prior: Direction | undefined, next: Direction): boolean =>
  prior !== next;

/** True when [next] must be written as an override of a prior mark. */
export const isCorrection = (prior: Direction | undefined, next: Direction): boolean =>
  prior !== undefined && prior !== next;

/**
 * Current state per subject from a newest-first event feed.
 *
 * `GET /events` orders by `effective_time desc`, so the first row seen for a
 * subject is their latest — later rows are history and must not overwrite it.
 */
export function latestBySubject<T extends { subject_id: string; direction: Direction }>(
  events: T[],
): Map<string, Direction> {
  const latest = new Map<string, Direction>();
  for (const e of events) {
    if (!latest.has(e.subject_id)) latest.set(e.subject_id, e.direction);
  }
  return latest;
}

/** A PIN check-in is an IN, not a PRESENT, but the person is still here. */
export const countsAsPresent = (d: Direction | undefined): boolean =>
  d === "PRESENT" || d === "IN";
