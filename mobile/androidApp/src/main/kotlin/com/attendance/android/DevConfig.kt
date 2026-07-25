package com.attendance.android

/**
 * Dev wiring. baseUrl comes from BuildConfig (injected at build time, nothing
 * secret committed). Auth is a real login (LoginScreen → refreshable tokens in
 * PrefsTokenStore), and the tenant id now comes from /auth/me — local rows must
 * key on the server's tenant or the roster query returns nothing.
 */
object DevConfig {
    val baseUrl: String = BuildConfig.API_BASE_URL
    const val deviceId: String = "emulator-pixel-9a"
}
