package com.attendance.android

import java.security.MessageDigest

/** SHA-256 hex. The raw PIN is never stored or logged, only this digest. */
object PinHasher {
    fun sha256(input: String): String =
        MessageDigest.getInstance("SHA-256").digest(input.toByteArray())
            .joinToString("") { "%02x".format(it) }
}
