package com.attendance.domain

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RosterMarkRulesTest {
    @Test
    fun firstMarkIsNotACorrection() {
        assertFalse(RosterMarkRules.isCorrection(prior = null, next = Direction.PRESENT))
        assertTrue(RosterMarkRules.shouldRecord(prior = null, next = Direction.PRESENT))
    }

    @Test
    fun changingAMarkIsACorrection() {
        assertTrue(RosterMarkRules.isCorrection(prior = Direction.PRESENT, next = Direction.ABSENT))
        assertTrue(RosterMarkRules.shouldRecord(prior = Direction.PRESENT, next = Direction.ABSENT))
    }

    @Test
    fun reTappingTheSameStateWritesNothing() {
        assertFalse(RosterMarkRules.shouldRecord(prior = Direction.PRESENT, next = Direction.PRESENT))
        // and if it somehow reached isCorrection, same state is not a correction
        assertFalse(RosterMarkRules.isCorrection(prior = Direction.PRESENT, next = Direction.PRESENT))
    }
}
