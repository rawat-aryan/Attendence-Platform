package com.attendance.android

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.attendance.data.ApiClient
import com.attendance.data.AttendanceStore
import com.attendance.data.DatabaseDriverFactory
import com.attendance.data.SyncEngine
import com.attendance.data.SyncResult
import com.attendance.data.SyncScheduler

/** Builds a SyncEngine from an Android context + DevConfig. Shared by the
 *  manual "Sync now" button and the background worker. */
fun buildSyncEngine(context: Context): SyncEngine {
    val store = AttendanceStore(DatabaseDriverFactory(context.applicationContext))
    return SyncEngine(store, ApiClient(DevConfig.baseUrl), DevConfig.token, DevConfig.deviceId)
}

/** WorkManager-backed scheduler: runs a sync once the device has connectivity. */
class WorkManagerSyncScheduler(private val context: Context) : SyncScheduler {
    override fun scheduleOnReconnect() {
        val request = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context)
            .enqueueUniqueWork("attendance-sync", ExistingWorkPolicy.KEEP, request)
    }
}

class SyncWorker(appContext: Context, params: WorkerParameters) :
    CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result =
        when (buildSyncEngine(applicationContext).sync()) {
            is SyncResult.Failed -> Result.retry() // still offline / server down — try again later
            else -> Result.success()
        }
}
