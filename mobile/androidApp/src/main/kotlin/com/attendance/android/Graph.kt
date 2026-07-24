package com.attendance.android

import android.app.Application
import android.content.Context
import com.attendance.data.ApiClient
import com.attendance.data.AttendanceStore
import com.attendance.data.DatabaseDriverFactory
import com.attendance.data.SyncEngine
import com.attendance.data.TokenSession
import com.attendance.data.TokenStore
import com.attendance.data.toAuthTokens

/**
 * Process-wide singletons. The UI and the background SyncWorker MUST share one
 * AttendanceStore: SQLDelight only notifies query listeners about writes made
 * through the same driver, so a shared store is what lets the live pending
 * count react to a background sync.
 */
object Graph {
    private lateinit var app: Context
    fun init(context: Context) { app = context.applicationContext }

    val store: AttendanceStore by lazy { AttendanceStore(DatabaseDriverFactory(app)) }
    val api: ApiClient by lazy { ApiClient(DevConfig.baseUrl) }
    val tokenStore: TokenStore by lazy { PrefsTokenStore(app) }
    private val session by lazy {
        TokenSession(
            store = tokenStore,
            refresh = { rt -> api.refresh(rt).toAuthTokens() },
            isUnauthorized = ApiClient.isUnauthorized,
        )
    }
    val syncEngine: SyncEngine by lazy { SyncEngine(store, api, session, DevConfig.deviceId) }
}

class AttendanceApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Graph.init(this)
    }
}
