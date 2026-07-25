package com.attendance.android

import android.app.Application
import android.content.Context
import com.attendance.data.ApiClient
import com.attendance.data.AttendanceStore
import com.attendance.data.DatabaseDriverFactory
import com.attendance.data.RosterSync
import com.attendance.data.SyncEngine
import com.attendance.data.TokenSession
import com.attendance.data.toAuthTokens

/**
 * Process-wide singletons. The UI and the background SyncWorker MUST share one
 * AttendanceStore: SQLDelight only notifies query listeners about writes made
 * through the same driver, so a shared store is what lets the live pending
 * count and the roster react to a background sync.
 */
object Graph {
    private lateinit var app: Context
    fun init(context: Context) { app = context.applicationContext }

    val store: AttendanceStore by lazy { AttendanceStore(DatabaseDriverFactory(app)) }
    val api: ApiClient by lazy { ApiClient(DevConfig.baseUrl) }
    val tokenStore: PrefsTokenStore by lazy { PrefsTokenStore(app) }
    val session: TokenSession by lazy {
        TokenSession(
            store = tokenStore,
            refresh = { rt -> api.refresh(rt).toAuthTokens() },
            isUnauthorized = ApiClient.isUnauthorized,
        )
    }
    val syncEngine: SyncEngine by lazy { SyncEngine(store, api, session, DevConfig.deviceId) }
    val rosterSync: RosterSync by lazy { RosterSync(store, api, session) }
}

class AttendanceApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Graph.init(this)
    }
}
