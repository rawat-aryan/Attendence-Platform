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
    private val token: String,
    private val deviceId: String? = null,
) {
    suspend fun sync(): SyncResult {
        val pending = store.pendingEvents()
        if (pending.isEmpty()) return SyncResult.NothingToDo
        return try {
            val out = api.syncEvents(
                SyncInDto(events = pending.map { it.toEventInDto() }, deviceId = deviceId),
                token,
            )
            val conflicts = out.conflicts.map { it.id }.toSet()
            out.accepted.forEach { id ->
                store.setSyncState(id, if (id in conflicts) SyncState.CONFLICT else SyncState.SYNCED)
            }
            SyncResult.Done(accepted = out.accepted.size, conflicts = out.conflicts.size)
        } catch (e: Exception) {
            // Offline or server error: leave everything PENDING to retry later.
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
