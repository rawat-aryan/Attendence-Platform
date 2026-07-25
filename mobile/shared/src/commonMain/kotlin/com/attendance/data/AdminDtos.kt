package com.attendance.data

import kotlinx.serialization.Serializable

// Wire shapes for /auth/me and /subjects. camelCase here maps to the backend's
// snake_case via JsonNamingStrategy.SnakeCase (configured in ApiClient).

/** GET /api/v1/auth/me. `tenantId` is null only for a SUPER_ADMIN, which has no
 *  tenant and therefore no roster — the app refuses that login. */
@Serializable
data class MeDto(
    val id: String,
    val email: String,
    val role: String,
    val tenantId: String? = null,
)

@Serializable
data class SubjectDto(
    val id: String,
    val tenantId: String,
    val displayName: String,
    val siteId: String? = null,
    val externalRef: String? = null,
    val phone: String? = null,
    val isActive: Boolean = true,
)

/** POST/PATCH body. Only the fields the phone can set — the rest of SubjectIn
 *  (dates, metadata) belongs to the web console. */
@Serializable
data class SubjectInDto(
    val displayName: String,
    val siteId: String? = null,
    val externalRef: String? = null,
    val phone: String? = null,
    val isActive: Boolean = true,
)
