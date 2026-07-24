package com.attendance.android

/**
 * Dev wiring. baseUrl comes from BuildConfig (injected at build time, nothing
 * secret committed). Auth is now a real login (LoginScreen → refreshable tokens
 * in PrefsTokenStore); the old build-time AUTH_TOKEN is gone.
 */
object DevConfig {
    val baseUrl: String = BuildConfig.API_BASE_URL
    const val deviceId: String = "emulator-pixel-9a"
    const val tenantId: String = "demo-tenant"
}
