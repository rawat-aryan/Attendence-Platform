package com.attendance.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ExitToApp
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.windowsizeclass.ExperimentalMaterial3WindowSizeClassApi
import androidx.compose.material3.windowsizeclass.WindowWidthSizeClass
import androidx.compose.material3.windowsizeclass.calculateWindowSizeClass
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import com.attendance.data.RosterSync
import kotlinx.coroutines.launch

private enum class Screen(val label: String, val icon: ImageVector) {
    Mark("Mark", Icons.Default.Check),
    Pin("PIN pad", Icons.Default.Lock),
    People("People", Icons.Default.Person),
}

class MainActivity : ComponentActivity() {

    @OptIn(ExperimentalMaterial3WindowSizeClassApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Flush anything captured offline as soon as the network is available.
        val scheduleSync = { WorkManagerSyncScheduler(applicationContext).scheduleOnReconnect() }
        scheduleSync()
        setContent {
            AttendanceTheme {
                val widthClass = calculateWindowSizeClass(this).widthSizeClass
                val columns = if (widthClass == WindowWidthSizeClass.Compact) 1 else 2
                Surface(Modifier.fillMaxSize()) {
                    Root(columns = columns, onCaptured = scheduleSync)
                }
            }
        }
    }
}

@Composable
private fun Root(columns: Int, onCaptured: () -> Unit) {
    // A signed-in session is tokens AND a profile: the tenant id is what every
    // local roster query keys on, so the app is not usable without it.
    var profile by remember {
        mutableStateOf(Graph.tokenStore.profile()?.takeIf { Graph.tokenStore.tokens() != null })
    }

    val current = profile
    if (current == null) {
        LoginScreen(onSignedIn = { profile = it })
        return
    }
    SignedIn(
        profile = current,
        columns = columns,
        onCaptured = onCaptured,
        onSignOut = {
            Graph.tokenStore.clear()
            profile = null
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SignedIn(
    profile: Profile,
    columns: Int,
    onCaptured: () -> Unit,
    onSignOut: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val snackbars = remember { SnackbarHostState() }
    var screen by rememberSaveable { mutableStateOf(Screen.Mark) }
    var menuOpen by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }

    val tabs = Screen.entries.filter { it != Screen.People || profile.canManagePeople }

    fun refreshPeople(announce: Boolean) {
        if (refreshing) return
        scope.launch {
            refreshing = true
            when (val r = Graph.rosterSync.pull()) {
                is RosterSync.Result.Done ->
                    if (announce) snackbars.showSnackbar("${r.count} people up to date")
                // Offline is normal — the cached roster still works, so this is
                // only worth surfacing when the refresh was asked for.
                is RosterSync.Result.Failed ->
                    if (announce) snackbars.showSnackbar("Could not refresh: ${r.error}")
            }
            refreshing = false
        }
    }

    // Pull once per launch so a device that was off overnight opens up current.
    LaunchedEffect(profile.tenantId) { refreshPeople(announce = false) }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbars) },
        topBar = {
            TopAppBar(
                title = { Text(screen.label) },
                actions = {
                    IconButton(onClick = { refreshPeople(announce = true) }, enabled = !refreshing) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh people")
                    }
                    // Sign out lives behind the overflow deliberately: it used to
                    // be a bare text button next to "PIN pad", one mis-tap from
                    // ending a teacher's session mid-class.
                    IconButton(onClick = { menuOpen = true }) {
                        Icon(Icons.Default.MoreVert, contentDescription = "More")
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text(profile.email) },
                            onClick = { menuOpen = false },
                            enabled = false,
                        )
                        DropdownMenuItem(
                            text = { Text("Sign out") },
                            leadingIcon = { Icon(Icons.Default.ExitToApp, contentDescription = null) },
                            onClick = {
                                menuOpen = false
                                onSignOut()
                            },
                        )
                    }
                },
            )
        },
        bottomBar = {
            if (tabs.size > 1) {
                NavigationBar {
                    tabs.forEach { tab ->
                        NavigationBarItem(
                            selected = screen == tab,
                            onClick = { screen = tab },
                            icon = { Icon(tab.icon, contentDescription = null) },
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        val content = Modifier.fillMaxSize().padding(padding)
        when (screen) {
            Screen.Mark -> ManualRosterCapture(
                store = Graph.store,
                syncEngine = Graph.syncEngine,
                tenantId = profile.tenantId,
                columns = columns,
                onCaptured = onCaptured,
                modifier = content,
            )

            Screen.Pin -> PinCapture(
                store = Graph.store,
                tenantId = profile.tenantId,
                onRecorded = onCaptured,
                modifier = content,
            )

            Screen.People -> ManagePeople(
                store = Graph.store,
                rosterSync = Graph.rosterSync,
                tenantId = profile.tenantId,
                modifier = content,
            )
        }
    }
}
