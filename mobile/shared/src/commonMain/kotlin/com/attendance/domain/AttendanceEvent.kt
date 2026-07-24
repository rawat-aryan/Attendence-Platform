package com.attendance.domain

import kotlinx.datetime.Instant

/** Direction of an attendance mark. Mirrors the backend Direction enum. */
enum class Direction { IN, OUT, PRESENT, ABSENT, LEAVE }

/** How the mark was captured. Mirrors the backend CaptureMethod enum. */
enum class CaptureMethod { FACE, FINGERPRINT, QR, NFC, MANUAL, GEO, PIN, RFID }

/** Local sync lifecycle. PENDING until the server accepts it; CONFLICT if rejected. */
enum class SyncState { PENDING, SYNCED, CONFLICT }

/**
 * A single attendance event. Append-only: a correction is a new event with
 * [isOverride] = true, never a mutation of an existing one (PROJECT_PLAN §8).
 * [id] is client-generated and doubles as the idempotency key for sync.
 */
data class AttendanceEvent(
    val id: String,
    val tenantId: String,
    val siteId: String?,
    val subjectId: String,
    val direction: Direction,
    val deviceTime: Instant,
    val serverTime: Instant?,
    val effectiveTime: Instant,
    val captureMethod: CaptureMethod,
    val actorId: String?,
    val confidence: Double?,
    val evidenceRef: String?,
    val lat: Double?,
    val lng: Double?,
    val accuracyM: Double?,
    val deviceId: String?,
    val isOverride: Boolean,
    val overrideReason: String?,
    val syncState: SyncState,
    val createdAt: Instant,
)
