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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier

class MainActivity : ComponentActivity() {

    @OptIn(ExperimentalMaterial3WindowSizeClassApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Graph.store.seedDemoRosterIfEmpty(DevConfig.tenantId)
        seedDemoPins(Graph.store)
        // Flush anything captured offline as soon as the network is available.
        val scheduleSync = { WorkManagerSyncScheduler(applicationContext).scheduleOnReconnect() }
        scheduleSync()
        setContent {
            MaterialTheme {
                var signedIn by rememberSaveable { mutableStateOf(Graph.tokenStore.tokens() != null) }
                var pinMode by rememberSaveable { mutableStateOf(false) }
                val widthClass = calculateWindowSizeClass(this).widthSizeClass
                val columns = if (widthClass == WindowWidthSizeClass.Compact) 1 else 2
                Surface(Modifier.fillMaxSize()) {
                    if (!signedIn) {
                        LoginScreen(
                            api = Graph.api,
                            tokenStore = Graph.tokenStore,
                            onLoggedIn = { signedIn = true },
                        )
                    } else if (pinMode) {
                        PinCapture(
                            store = Graph.store,
                            onBack = { pinMode = false },
                            onRecorded = scheduleSync,
                        )
                    } else {
                        ManualRosterCapture(
                            store = Graph.store,
                            syncEngine = Graph.syncEngine,
                            columns = columns,
                            onOpenPinPad = { pinMode = true },
                            onSignOut = {
                                Graph.tokenStore.clear()
                                signedIn = false
                            },
                        )
                    }
                }
            }
        }
    }
}
