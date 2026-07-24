package com.attendance.data

import kotlinx.serialization.Serializable

// Wire shapes for /api/v1/auth. camelCase maps to the backend's snake_case via
// JsonNamingStrategy.SnakeCase (configured in ApiClient), same as SyncDtos.

@Serializable
data class LoginInDto(val email: String, val password: String)

@Serializable
data class RefreshInDto(val refreshToken: String)

@Serializable
data class TokenOutDto(val accessToken: String, val refreshToken: String)

/** The access/refresh pair as held on-device. */
data class AuthTokens(val access: String, val refresh: String)

fun TokenOutDto.toAuthTokens() = AuthTokens(accessToken, refreshToken)

/**
 * Where the app keeps its tokens between launches. Implemented per platform
 * (Android: app-private prefs). Presence of a value is what "signed in" means.
 */
interface TokenStore {
    fun tokens(): AuthTokens?
    fun save(tokens: AuthTokens)
    fun clear()
}

/**
 * Runs an authed call, transparently refreshing an expired access token once.
 * Access tokens live ~30 min, so a device left overnight will 401 mid-sync;
 * this is what stops that from being a permanent auth-death until re-login.
 *
 * The 401 test and the refresh call are injected so the whole retry/clear
 * dance is testable without a network or DB (see TokenSessionTest).
 */
class TokenSession(
    private val store: TokenStore,
    private val refresh: suspend (refreshToken: String) -> AuthTokens,
    private val isUnauthorized: (Throwable) -> Boolean,
) {
    /** No usable tokens on device — caller should route to the login screen. */
    class NotSignedIn : Exception("not signed in")

    suspend fun <T> authed(call: suspend (accessToken: String) -> T): T {
        val current = store.tokens() ?: throw NotSignedIn()
        return try {
            call(current.access)
        } catch (e: Throwable) {
            if (!isUnauthorized(e)) throw e
            // Access token expired: refresh once. If refresh itself is rejected,
            // the session is dead — clear it so the app forces a fresh login.
            val fresh = try {
                refresh(current.refresh)
            } catch (re: Throwable) {
                if (isUnauthorized(re)) store.clear()
                throw re
            }
            store.save(fresh)
            call(fresh.access)
        }
    }
}
