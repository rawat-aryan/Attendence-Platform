package com.attendance.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.attendance.data.AttendanceStore
import com.attendance.data.SyncEngine
import com.attendance.data.SyncResult
import com.attendance.domain.Direction
import kotlinx.coroutines.launch
import kotlinx.datetime.Clock
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atStartOfDayIn
import kotlinx.datetime.toLocalDateTime

/**
 * ManualRosterCapture — a teacher marks a class fully offline. Each tap appends
 * an event to the local DB (PENDING); re-marking writes a correction, never a
 * mutation (the store enforces the append-only rule). [columns] comes from the
 * window size class so phone shows one column and tablet/kiosk show two.
 */
@Composable
fun ManualRosterCapture(
    store: AttendanceStore,
    syncEngine: SyncEngine,
    columns: Int,
    onOpenPinPad: () -> Unit,
    onSignOut: () -> Unit,
    tenantId: String = "demo-tenant",
) {
    val scope = rememberCoroutineScope()
    // "Today" in the device's local day, expressed as a UTC instant for the query.
    val dayStart = remember {
        val tz = TimeZone.currentSystemDefault()
        Clock.System.now().toLocalDateTime(tz).date.atStartOfDayIn(tz)
    }
    val roster = remember { store.activeRoster(tenantId) }
    val marks = remember { mutableStateMapOf<String, Direction>().apply { putAll(store.marksSince(dayStart)) } }
    // Live: reflects marks, the manual sync, and the background sync worker alike.
    val pending by remember { store.observePendingCount() }.collectAsState(initial = store.pendingCount())

    fun set(subjectId: String, dir: Direction) {
        val prior = marks[subjectId]
        if (store.mark(tenantId, subjectId, dir, prior)) {
            marks[subjectId] = dir
        }
    }

    var syncStatus by remember { mutableStateOf<String?>(null) }
    var syncing by remember { mutableStateOf(false) }

    val present = marks.values.count { it == Direction.PRESENT }
    val absent = marks.values.count { it == Direction.ABSENT }

    Column(Modifier.fillMaxSize().statusBarsPadding().padding(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "Mark attendance",
                style = MaterialTheme.typography.headlineSmall,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = onOpenPinPad) { Text("PIN pad") }
            TextButton(onClick = onSignOut) { Text("Sign out") }
            Button(
                enabled = !syncing,
                onClick = {
                    scope.launch {
                        syncing = true
                        syncStatus = "Syncing…"
                        syncStatus = when (val r = syncEngine.sync()) {
                            is SyncResult.Done -> "Synced ${r.accepted}" +
                                if (r.conflicts > 0) " (${r.conflicts} conflict)" else ""
                            SyncResult.NothingToDo -> "Nothing to sync"
                            is SyncResult.Failed -> "Sync failed: ${r.error}"
                        }
                        syncing = false
                    }
                },
            ) { Text("Sync now") }
        }
        Text(
            "Present $present · Absent $absent · Unmarked ${roster.size - marks.size}   ·   $pending pending" +
                (syncStatus?.let { "   ·   $it" } ?: ""),
            style = MaterialTheme.typography.bodyMedium,
            modifier = Modifier.padding(top = 4.dp, bottom = 12.dp),
        )
        LazyVerticalGrid(
            columns = GridCells.Fixed(columns),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(roster, key = { it.id }) { subject ->
                RosterRow(
                    name = subject.displayName,
                    mark = marks[subject.id],
                    onPresent = { set(subject.id, Direction.PRESENT) },
                    onAbsent = { set(subject.id, Direction.ABSENT) },
                )
            }
        }
    }
}

@Composable
private fun RosterRow(
    name: String,
    mark: Direction?,
    onPresent: () -> Unit,
    onAbsent: () -> Unit,
) {
    Card {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(name, Modifier.weight(1f), fontWeight = FontWeight.Medium)
            MarkButton("Present", selected = mark == Direction.PRESENT, onClick = onPresent)
            MarkButton("Absent", selected = mark == Direction.ABSENT, onClick = onAbsent)
        }
    }
}

@Composable
private fun MarkButton(label: String, selected: Boolean, onClick: () -> Unit) {
    if (selected) FilledTonalButton(onClick = onClick) { Text(label) }
    else OutlinedButton(onClick = onClick) { Text(label) }
}
