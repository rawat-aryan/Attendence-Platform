package com.attendance.android

/**
 * Dev wiring for the sync demo. baseUrl/token come from BuildConfig (injected at
 * build time, nothing secret committed). ponytail: real auth is a login screen
 * that stores a refreshable token — later in Phase 3, not here.
 */
object DevConfig {
    val baseUrl: String = BuildConfig.API_BASE_URL
    val token: String = BuildConfig.AUTH_TOKEN
    const val deviceId: String = "emulator-pixel-9a"
    const val tenantId: String = "demo-tenant"
}
