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
class MainActivity : ComponentActivity() {

    @OptIn(ExperimentalMaterial3WindowSizeClassApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Graph.store.seedDemoRosterIfEmpty(DevConfig.tenantId)
        // Flush anything captured offline as soon as the network is available.
        WorkManagerSyncScheduler(applicationContext).scheduleOnReconnect()
        setContent {
            MaterialTheme {
                val widthClass = calculateWindowSizeClass(this).widthSizeClass
                val columns = if (widthClass == WindowWidthSizeClass.Compact) 1 else 2
                Surface(Modifier.fillMaxSize()) {
                    ManualRosterCapture(
                        store = Graph.store,
                        syncEngine = Graph.syncEngine,
                        columns = columns,
                    )
                }
            }
        }
    }
}
