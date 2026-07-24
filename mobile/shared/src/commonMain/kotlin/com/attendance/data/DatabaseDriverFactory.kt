package com.attendance.data

import app.cash.sqldelight.db.SqlDriver

/**
 * Platform seam for the SQLDelight driver: Android needs a Context, iOS does not.
 * This is the KMP expect/actual pattern the PROJECT_PLAN calls for around
 * platform-owned resources — do not try to share the driver itself.
 */
expect class DatabaseDriverFactory {
    fun create(): SqlDriver
}
