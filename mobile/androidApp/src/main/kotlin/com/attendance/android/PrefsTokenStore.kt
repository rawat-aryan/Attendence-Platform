package com.attendance.android

import android.content.Context
import com.attendance.data.AuthTokens
import com.attendance.data.MeDto
import com.attendance.data.TokenStore

/** Who is signed in. Cached so the app can start straight into capture mode
 *  offline, without waiting on /auth/me. */
data class Profile(
    val userId: String,
    val email: String,
    val role: String,
    val tenantId: String,
) {
    /** Roles that may create or edit people. Mirrors `ADMINS` in the backend's
     *  routers/admin.py — a MARKER calling POST /subjects gets a 403. */
    val canManagePeople: Boolean
        get() = role == "TENANT_ADMIN" || role == "SITE_MANAGER"
}

/**
 * Tokens and the signed-in profile in app-private SharedPreferences.
 * ponytail: plain prefs — app-private but not encrypted at rest. Swap for
 * androidx.security EncryptedSharedPreferences before prod (§3 dep sign-off).
 */
class PrefsTokenStore(context: Context) : TokenStore {
    private val prefs = context.getSharedPreferences("att.auth", Context.MODE_PRIVATE)

    override fun tokens(): AuthTokens? {
        val access = prefs.getString(ACCESS, null) ?: return null
        val refresh = prefs.getString(REFRESH, null) ?: return null
        return AuthTokens(access, refresh)
    }

    override fun save(tokens: AuthTokens) {
        prefs.edit().putString(ACCESS, tokens.access).putString(REFRESH, tokens.refresh).apply()
    }

    /** Clears the profile too — a cleared session must not leave the previous
     *  user's tenant id behind for the next one to inherit. */
    override fun clear() = prefs.edit().clear().apply()

    fun profile(): Profile? {
        return Profile(
            userId = prefs.getString(USER, null) ?: return null,
            email = prefs.getString(EMAIL, null) ?: return null,
            role = prefs.getString(ROLE, null) ?: return null,
            tenantId = prefs.getString(TENANT, null) ?: return null,
        )
    }

    /** Returns null for a SUPER_ADMIN: it has no tenant, every tenant-scoped
     *  route 403s for it, so there is no roster this app could show. */
    fun saveProfile(me: MeDto): Profile? {
        val tenantId = me.tenantId ?: return null
        val profile = Profile(me.id, me.email, me.role, tenantId)
        prefs.edit()
            .putString(USER, profile.userId)
            .putString(EMAIL, profile.email)
            .putString(ROLE, profile.role)
            .putString(TENANT, profile.tenantId)
            .apply()
        return profile
    }

    private companion object {
        const val ACCESS = "access"
        const val REFRESH = "refresh"
        const val USER = "user_id"
        const val EMAIL = "email"
        const val ROLE = "role"
        const val TENANT = "tenant_id"
    }
}
