package com.attendance.data

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToOne
import com.attendance.db.AttendanceDb
import com.attendance.domain.AttendanceEvent
import com.attendance.domain.CaptureMethod
import com.attendance.domain.Direction
import com.attendance.domain.RosterMarkRules
import com.attendance.domain.Subject
import com.attendance.domain.SyncState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.datetime.Clock
import kotlinx.datetime.Instant
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

/**
 * Single local store over the SQLDelight DB: the offline roster (subjects) and
 * the append-only event log. Writes land locally as PENDING; the sync layer
 * (later in Phase 3) pushes them.
 */
class AttendanceStore(driverFactory: DatabaseDriverFactory) {
    private val db = AttendanceDb(driverFactory.create())
    private val events = db.attendanceEventQueries
    private val subjects = db.subjectQueries

    // ---- Roster ----

    fun activeRoster(tenantId: String): List<Subject> =
        subjects.activeForTenant(tenantId) { id, name, siteId -> Subject(id, name, siteId) }
            .executeAsList()

    /** Seed a demo class so the offline flow is usable before sync exists.
     *  IDs are fixed UUIDs so they line up with backend subject rows during a
     *  sync demo. ponytail: stopgap — replace with subjects synced down. */
    fun seedDemoRosterIfEmpty(tenantId: String) {
        if (subjects.count().executeAsOne() > 0L) return
        DEMO_ROSTER.forEachIndexed { i, (id, name) ->
            subjects.upsert(id, tenantId, null, "R${i + 1}", name, 1, null)
        }
    }

    /** Store a subject's PIN hash. Caller hashes; the raw PIN never reaches here. */
    fun setPinHash(subjectId: String, pinHash: String) = subjects.setPinHash(pinHash, subjectId)

    /** Resolve a self-service PIN (already hashed) to a subject, if any. */
    fun findByPinHash(pinHash: String): Subject? =
        subjects.findByPinHash(pinHash) { id, name, siteId -> Subject(id, name, siteId) }
            .executeAsOneOrNull()

    companion object {
        val DEMO_ROSTER = listOf(
            "00000000-0000-4000-8000-000000000001" to "Aarav Sharma",
            "00000000-0000-4000-8000-000000000002" to "Diya Patel",
            "00000000-0000-4000-8000-000000000003" to "Kabir Singh",
            "00000000-0000-4000-8000-000000000004" to "Ananya Rao",
            "00000000-0000-4000-8000-000000000005" to "Vivaan Gupta",
            "00000000-0000-4000-8000-000000000006" to "Ishaan Nair",
        )
    }

    // ---- Capture ----

    /** subjectId -> current mark since [since], last write wins. */
    fun marksSince(since: Instant): Map<String, Direction> =
        events.marksSince(since.toEpochMilliseconds()).executeAsList()
            .associate { it.subjectId to Direction.valueOf(it.direction) }

    /**
     * Record a manual mark. If it changes a prior mark it is written as a
     * correction (isOverride=true); the prior event is never touched. Returns
     * false and writes nothing when the state is unchanged.
     */
    @OptIn(ExperimentalUuidApi::class)
    fun mark(tenantId: String, subjectId: String, direction: Direction, prior: Direction?): Boolean {
        if (!RosterMarkRules.shouldRecord(prior, direction)) return false
        val correction = RosterMarkRules.isCorrection(prior, direction)
        val now = Clock.System.now()
        record(
            AttendanceEvent(
                id = Uuid.random().toString(),
                tenantId = tenantId,
                siteId = null,
                subjectId = subjectId,
                direction = direction,
                deviceTime = now,
                serverTime = null,
                effectiveTime = now,
                captureMethod = CaptureMethod.MANUAL,
                actorId = null,
                confidence = null,
                evidenceRef = null,
                lat = null,
                lng = null,
                accuracyM = null,
                deviceId = null,
                isOverride = correction,
                overrideReason = if (correction) "roster re-mark" else null,
                syncState = SyncState.PENDING,
                createdAt = now,
            )
        )
        return true
    }

    /**
     * Record a self-service PIN check-in/out. actorId == subjectId (self-marked).
     * Direction toggles: if the subject's last event since [dayStart] was IN,
     * this is OUT; otherwise IN. Each is its own event, never an override.
     * Returns the direction recorded.
     */
    @OptIn(ExperimentalUuidApi::class)
    fun recordPin(tenantId: String, subjectId: String, dayStart: Instant): Direction {
        val last = events.lastDirectionSince(subjectId, dayStart.toEpochMilliseconds())
            .executeAsOneOrNull()
        val direction = if (last == Direction.IN.name) Direction.OUT else Direction.IN
        val now = Clock.System.now()
        record(
            AttendanceEvent(
                id = Uuid.random().toString(),
                tenantId = tenantId,
                siteId = null,
                subjectId = subjectId,
                direction = direction,
                deviceTime = now,
                serverTime = null,
                effectiveTime = now,
                captureMethod = CaptureMethod.PIN,
                actorId = subjectId, // self-marked
                confidence = null,
                evidenceRef = null,
                lat = null,
                lng = null,
                accuracyM = null,
                deviceId = null,
                isOverride = false,
                overrideReason = null,
                syncState = SyncState.PENDING,
                createdAt = now,
            )
        )
        return direction
    }

    fun pendingCount(): Long = events.countPending().executeAsOne()

    /** Live pending count. Emits whenever any writer on this store changes the
     *  events table — the manual sync, a mark, or the background sync worker —
     *  which is why UI and worker must share one store instance. */
    fun observePendingCount(): Flow<Long> =
        events.countPending().asFlow().mapToOne(Dispatchers.Default)

    /** All events still awaiting sync, as domain objects. */
    fun pendingEvents(): List<AttendanceEvent> =
        events.selectPending().executeAsList().map { r ->
            AttendanceEvent(
                id = r.id,
                tenantId = r.tenantId,
                siteId = r.siteId,
                subjectId = r.subjectId,
                direction = Direction.valueOf(r.direction),
                deviceTime = Instant.fromEpochMilliseconds(r.deviceTime),
                serverTime = r.serverTime?.let { Instant.fromEpochMilliseconds(it) },
                effectiveTime = Instant.fromEpochMilliseconds(r.effectiveTime),
                captureMethod = CaptureMethod.valueOf(r.captureMethod),
                actorId = r.actorId,
                confidence = r.confidence,
                evidenceRef = r.evidenceRef,
                lat = r.lat,
                lng = r.lng,
                accuracyM = r.accuracyM,
                deviceId = r.deviceId,
                isOverride = r.isOverride == 1L,
                overrideReason = r.overrideReason,
                syncState = SyncState.valueOf(r.syncState),
                createdAt = Instant.fromEpochMilliseconds(r.createdAt),
            )
        }

    /** Mark an event's sync outcome. syncState is the one column ever written
     *  after insert — the append-only rule is otherwise absolute. */
    fun setSyncState(id: String, state: SyncState) = events.setSyncState(state.name, id)

    /** Persist an event. Never updates an existing row (append-only). */
    private fun record(e: AttendanceEvent) = events.insert(
        id = e.id,
        tenantId = e.tenantId,
        siteId = e.siteId,
        subjectId = e.subjectId,
        direction = e.direction.name,
        deviceTime = e.deviceTime.toEpochMilliseconds(),
        serverTime = e.serverTime?.toEpochMilliseconds(),
        effectiveTime = e.effectiveTime.toEpochMilliseconds(),
        captureMethod = e.captureMethod.name,
        actorId = e.actorId,
        confidence = e.confidence,
        evidenceRef = e.evidenceRef,
        lat = e.lat,
        lng = e.lng,
        accuracyM = e.accuracyM,
        deviceId = e.deviceId,
        isOverride = if (e.isOverride) 1L else 0L,
        overrideReason = e.overrideReason,
        syncState = e.syncState.name,
        createdAt = e.createdAt.toEpochMilliseconds(),
    )
}
