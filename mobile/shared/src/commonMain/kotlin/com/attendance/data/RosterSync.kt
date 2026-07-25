package com.attendance.data

/**
 * Pulls the tenant's people down to the device.
 *
 * Separate from [SyncEngine] on purpose: events go up and must never be lost,
 * the roster comes down and is always safe to re-fetch. Both go through
 * [TokenSession] so an expired access token refreshes once and retries.
 */
class RosterSync(
    private val store: AttendanceStore,
    private val api: ApiClient,
    private val session: TokenSession,
) {
    sealed interface Result {
        data class Done(val count: Int) : Result
        data class Failed(val error: String) : Result
    }

    suspend fun pull(): Result =
        try {
            val rows = session.authed { token -> api.subjects(token) }
            store.replaceRoster(rows)
            Result.Done(rows.size)
        } catch (e: TokenSession.NotSignedIn) {
            Result.Failed("not signed in")
        } catch (e: Exception) {
            // Offline is the normal case, not an error worth shouting about —
            // the cached roster from the last pull stays usable.
            Result.Failed(e.message ?: "could not refresh people")
        }

    /** Create a person server-side, then refresh so the local row carries the
     *  server's id — events reference it, so it cannot be invented locally. */
    suspend fun create(body: SubjectInDto): Result =
        try {
            session.authed { token -> api.createSubject(body, token) }
            pull()
        } catch (e: Exception) {
            Result.Failed(e.message ?: "could not add person")
        }

    suspend fun setActive(id: String, displayName: String, active: Boolean): Result =
        try {
            session.authed { token ->
                api.updateSubject(id, SubjectInDto(displayName = displayName, isActive = active), token)
            }
            pull()
        } catch (e: Exception) {
            Result.Failed(e.message ?: "could not update person")
        }
}
