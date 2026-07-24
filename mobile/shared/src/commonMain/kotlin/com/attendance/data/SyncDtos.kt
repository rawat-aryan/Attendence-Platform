package com.attendance.data

import com.attendance.domain.AttendanceEvent
import kotlinx.serialization.Serializable

// Wire shapes for POST /api/v1/sync/events. camelCase here maps to the backend's
// snake_case via JsonNamingStrategy.SnakeCase (configured in ApiClient).

@Serializable
data class EventInDto(
    val id: String,
    val subjectId: String,
    val direction: String,
    val deviceTime: String,      // ISO-8601 UTC
    val captureMethod: String,
    val siteId: String? = null,
    val actorId: String? = null,
    val confidence: Double? = null,
    val evidenceRef: String? = null,
    val lat: Double? = null,
    val lng: Double? = null,
    val accuracyM: Double? = null,
    val deviceId: String? = null,
    val isOverride: Boolean = false,
    val overrideReason: String? = null,
)

@Serializable
data class SyncInDto(
    val events: List<EventInDto>,
    val deviceId: String? = null,
    val policyVersion: Int? = null,
)

@Serializable
data class SyncConflictDto(val id: String, val reason: String)

@Serializable
data class SyncOutDto(
    val accepted: List<String> = emptyList(),
    val conflicts: List<SyncConflictDto> = emptyList(),
)

fun AttendanceEvent.toEventInDto() = EventInDto(
    id = id,
    subjectId = subjectId,
    direction = direction.name,
    deviceTime = deviceTime.toString(),
    captureMethod = captureMethod.name,
    siteId = siteId,
    actorId = actorId,
    confidence = confidence,
    evidenceRef = evidenceRef,
    lat = lat,
    lng = lng,
    accuracyM = accuracyM,
    deviceId = deviceId,
    isOverride = isOverride,
    overrideReason = overrideReason,
)
