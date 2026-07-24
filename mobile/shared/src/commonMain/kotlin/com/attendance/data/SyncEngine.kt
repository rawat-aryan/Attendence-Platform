package com.attendance.data

import com.attendance.domain.SyncState

sealed interface SyncResult {
    data object NothingToDo : SyncResult
    data class Done(val accepted: Int, val conflicts: Int) : SyncResult
    data class Failed(val error: String) : SyncResult
}

/**
 * Pushes locally captured (PENDING) events to the backend and records the
 * outcome. The push is safe to retry: the server keys on the client-generated
 * event id, so a replayed batch is a no-op. Events flagged CONFLICT are still
 * "accepted" (durably stored) — the client stops resending them, never deletes.
 */
class SyncEngine(
    private val store: AttendanceStore,
    private val api: ApiClient,
    private val session: TokenSession,
    private val deviceId: String? = null,
) {
    suspend fun sync(): SyncResult {
        val pending = store.pendingEvents()
        if (pending.isEmpty()) return SyncResult.NothingToDo
        val body = SyncInDto(events = pending.map { it.toEventInDto() }, deviceId = deviceId)
        return try {
            // authed() attaches the access token and, on a 401, refreshes once
            // and retries — so an expired token self-heals instead of stalling.
            val out = session.authed { access -> api.syncEvents(body, access) }
            val conflicts = out.conflicts.map { it.id }.toSet()
            out.accepted.forEach { id ->
                store.setSyncState(id, if (id in conflicts) SyncState.CONFLICT else SyncState.SYNCED)
            }
            SyncResult.Done(accepted = out.accepted.size, conflicts = out.conflicts.size)
        } catch (e: TokenSession.NotSignedIn) {
            SyncResult.Failed("not signed in")
        } catch (e: Exception) {
            // Offline, server error, or a dead session: leave everything PENDING.
            SyncResult.Failed(e.message ?: "sync failed")
        }
    }
}

/**
 * Platform hook for background sync. Android backs this with WorkManager and a
 * connectivity constraint (PROJECT_PLAN §3), which is what makes "syncs on
 * reconnect" real; iOS will use BGTaskScheduler.
 */
interface SyncScheduler {
    /** Ensure a sync runs as soon as the network is available. */
    fun scheduleOnReconnect()
}
