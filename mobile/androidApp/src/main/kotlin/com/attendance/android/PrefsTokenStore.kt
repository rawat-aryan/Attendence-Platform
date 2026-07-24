package com.attendance.android

import android.content.Context
import com.attendance.data.AuthTokens
import com.attendance.data.TokenStore

/**
 * Tokens in app-private SharedPreferences.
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

    override fun clear() = prefs.edit().clear().apply()

    private companion object {
        const val ACCESS = "access"
        const val REFRESH = "refresh"
    }
}
