package com.attendance.domain

/** A single roster entry shown during capture. */
data class Subject(
    val id: String,
    val displayName: String,
    val siteId: String?,
)

/**
 * The append-only correction rule (PROJECT_PLAN §8, CLAUDE.md absolute rules):
 * a mark is only ever a *new* event. Re-marking a subject to a different state
 * is a correction — a new event with isOverride=true — never a mutation of the
 * first one. Marking a subject for the first time, or re-tapping the same
 * state, is not a correction.
 *
 * Pure so it can be checked without a database.
 */
object RosterMarkRules {
    /** True when [next] should be written as an override of a prior [prior] mark. */
    fun isCorrection(prior: Direction?, next: Direction): Boolean =
        prior != null && prior != next

    /** True when tapping [next] changes anything worth writing an event for. */
    fun shouldRecord(prior: Direction?, next: Direction): Boolean =
        prior != next
}
