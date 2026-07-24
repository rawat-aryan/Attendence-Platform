package com.attendance.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.windowsizeclass.ExperimentalMaterial3WindowSizeClassApi
import androidx.compose.material3.windowsizeclass.WindowWidthSizeClass
import androidx.compose.material3.windowsizeclass.calculateWindowSizeClass
import androidx.compose.ui.Modifier
import com.attendance.data.ApiClient
import com.attendance.data.AttendanceStore
import com.attendance.data.DatabaseDriverFactory
import com.attendance.data.SyncEngine

class MainActivity : ComponentActivity() {

    @OptIn(ExperimentalMaterial3WindowSizeClassApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = AttendanceStore(DatabaseDriverFactory(applicationContext))
        store.seedDemoRosterIfEmpty(DevConfig.tenantId)
        val syncEngine = SyncEngine(store, ApiClient(DevConfig.baseUrl), DevConfig.token, DevConfig.deviceId)
        // Flush anything captured offline as soon as the network is available.
        WorkManagerSyncScheduler(applicationContext).scheduleOnReconnect()
        setContent {
            MaterialTheme {
                val widthClass = calculateWindowSizeClass(this).widthSizeClass
                val columns = if (widthClass == WindowWidthSizeClass.Compact) 1 else 2
                Surface(Modifier.fillMaxSize()) {
                    ManualRosterCapture(store = store, syncEngine = syncEngine, columns = columns)
                }
            }
        }
    }
}
