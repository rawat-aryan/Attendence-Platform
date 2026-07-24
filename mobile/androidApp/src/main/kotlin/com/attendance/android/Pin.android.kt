package com.attendance.android

import com.attendance.data.AttendanceStore
import java.security.MessageDigest

/** SHA-256 hex. The raw PIN is never stored or logged, only this digest. */
object PinHasher {
    fun sha256(input: String): String =
        MessageDigest.getInstance("SHA-256").digest(input.toByteArray())
            .joinToString("") { "%02x".format(it) }
}

// Demo self-service PINs, aligned to AttendanceStore.DEMO_ROSTER order.
// ponytail: demo seed data. Real PINs arrive via credential sync-down and belong
// in platform secure storage (expect/actual), not a seeded column.
private val DEMO_PINS = listOf("1234", "2345", "3456", "4567", "5678", "6789")

fun seedDemoPins(store: AttendanceStore) {
    AttendanceStore.DEMO_ROSTER.forEachIndexed { i, (id, _) ->
        store.setPinHash(id, PinHasher.sha256(DEMO_PINS[i]))
    }
}
