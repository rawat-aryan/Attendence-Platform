package com.attendance.data

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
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

    // `hasPin` comes back as a Boolean because SQLDelight types `IS NOT NULL`
    // as one; `isActive` is a plain INTEGER column, so it stays a Long.
    private val toSubject = {
            id: String, name: String, siteId: String?, ref: String?, active: Long, hasPin: Boolean ->
        Subject(id, name, siteId, ref, active == 1L, hasPin)
    }

    fun activeRoster(tenantId: String): List<Subject> =
        subjects.activeForTenant(tenantId, toSubject).executeAsList()

    /** Live roster for capture. Reacts to a sync-down or an admin edit made on
     *  this device, for the same shared-store reason as [observePendingCount]. */
    fun observeActiveRoster(tenantId: String): Flow<List<Subject>> =
        subjects.activeForTenant(tenantId, toSubject).asFlow().mapToList(Dispatchers.Default)

    /** Admin listing — includes deactivated people so they can be brought back. */
    fun observeFullRoster(tenantId: String): Flow<List<Subject>> =
        subjects.allForTenant(tenantId, toSubject).asFlow().mapToList(Dispatchers.Default)

    /**
     * Replace the local roster with what the server just returned.
     *
     * Upsert rather than delete-and-insert: PIN hashes live only on this device
     * (the server has no PIN column), so wiping rows would silently unenroll
     * everybody. People removed server-side arrive as `isActive = false` — the
     * backend deactivates, it never deletes.
     */
    fun replaceRoster(rows: List<SubjectDto>) {
        db.transaction {
            rows.forEach { s ->
                val active = if (s.isActive) 1L else 0L
                subjects.insertIfMissing(
                    id = s.id,
                    tenantId = s.tenantId,
                    siteId = s.siteId,
                    externalRef = s.externalRef,
                    displayName = s.displayName,
                    isActive = active,
                )
                subjects.updateFromServer(
                    tenantId = s.tenantId,
                    siteId = s.siteId,
                    externalRef = s.externalRef,
                    displayName = s.displayName,
                    isActive = active,
                    id = s.id,
                )
            }
        }
    }

    /** Store a subject's PIN hash. Caller hashes; the raw PIN never reaches here. */
    fun setPinHash(subjectId: String, pinHash: String?) = subjects.setPinHash(pinHash, subjectId)

    /** True when another person on this device already uses that PIN. Two
     *  matches would make [findByPinHash] resolve to whichever sorts first. */
    fun pinTakenByAnother(pinHash: String, subjectId: String): Boolean =
        subjects.countOtherWithPinHash(pinHash, subjectId).executeAsOne() > 0L

    /** Resolve a self-service PIN (already hashed) to a subject, if any. */
    fun findByPinHash(pinHash: String): Subject? =
        subjects.findByPinHash(pinHash, toSubject).executeAsOneOrNull()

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
