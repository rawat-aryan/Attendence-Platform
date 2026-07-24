package com.attendance.android

import android.app.Application
import android.content.Context
import com.attendance.data.ApiClient
import com.attendance.data.AttendanceStore
import com.attendance.data.DatabaseDriverFactory
import com.attendance.data.SyncEngine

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
    val syncEngine: SyncEngine by lazy {
        SyncEngine(store, ApiClient(DevConfig.baseUrl), DevConfig.token, DevConfig.deviceId)
    }
}

class AttendanceApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Graph.init(this)
    }
}
