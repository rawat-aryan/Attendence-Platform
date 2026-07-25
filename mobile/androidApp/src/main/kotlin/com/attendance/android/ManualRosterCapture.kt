package com.attendance.android

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.attendance.data.AttendanceStore
import com.attendance.data.SyncEngine
import com.attendance.data.SyncResult
import com.attendance.domain.Direction
import com.attendance.domain.Subject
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
    tenantId: String,
    columns: Int,
    onCaptured: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    // "Today" in the device's local day, expressed as a UTC instant for the query.
    val dayStart = remember {
        val tz = TimeZone.currentSystemDefault()
        Clock.System.now().toLocalDateTime(tz).date.atStartOfDayIn(tz)
    }
    // Live: reflects a roster sync-down and admin edits, not just this screen.
    val roster by remember(tenantId) { store.observeActiveRoster(tenantId) }
        .collectAsState(initial = remember(tenantId) { store.activeRoster(tenantId) })
    val marks = remember { mutableStateMapOf<String, Direction>().apply { putAll(store.marksSince(dayStart)) } }
    val pending by remember { store.observePendingCount() }.collectAsState(initial = store.pendingCount())

    fun set(subjectId: String, dir: Direction) {
        val prior = marks[subjectId]
        if (store.mark(tenantId, subjectId, dir, prior)) {
            marks[subjectId] = dir
            onCaptured()
        }
    }

    var syncStatus by remember { mutableStateOf<String?>(null) }
    var syncing by remember { mutableStateOf(false) }

    // A PIN check-in is an IN, not a PRESENT, but the person is still here —
    // counting only PRESENT made someone who used the keypad look unmarked.
    val present = marks.values.count { it == Direction.PRESENT || it == Direction.IN }
    val absent = marks.values.count { it == Direction.ABSENT }
    val unmarked = (roster.size - marks.size).coerceAtLeast(0)

    Column(modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        SummaryBar(
            present = present,
            absent = absent,
            unmarked = unmarked,
            total = roster.size,
            pending = pending,
            syncing = syncing,
            status = syncStatus,
            onSync = {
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
        )

        if (roster.isEmpty()) {
            EmptyRoster()
            return@Column
        }

        LazyVerticalGrid(
            columns = GridCells.Fixed(columns),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            contentPadding = PaddingValues(bottom = 16.dp),
        ) {
            items(roster, key = { it.id }) { subject ->
                RosterRow(
                    subject = subject,
                    mark = marks[subject.id],
                    onPresent = { set(subject.id, Direction.PRESENT) },
                    onAbsent = { set(subject.id, Direction.ABSENT) },
                )
            }
        }
    }
}

@Composable
private fun SummaryBar(
    present: Int,
    absent: Int,
    unmarked: Int,
    total: Int,
    pending: Long,
    syncing: Boolean,
    status: String?,
    onSync: () -> Unit,
) {
    val marked = total - unmarked
    Column(Modifier.padding(vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    "$marked of $total marked",
                    style = MaterialTheme.typography.titleMedium,
                )
                Text(
                    "$present present · $absent absent · $unmarked to go",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Button(onClick = onSync, enabled = !syncing) {
                Text(if (pending > 0) "Sync $pending" else "Sync")
            }
        }
        LinearProgressIndicator(
            progress = { if (total == 0) 0f else marked.toFloat() / total },
            modifier = Modifier.fillMaxWidth().padding(top = 10.dp).height(6.dp),
            strokeCap = StrokeCap.Round,
        )
        status?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

@Composable
private fun EmptyRoster() {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Nobody on the roster yet", style = MaterialTheme.typography.titleMedium)
        Text(
            "Add people in the admin console, then pull to refresh with the button up top.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun RosterRow(
    subject: Subject,
    mark: Direction?,
    onPresent: () -> Unit,
    onAbsent: () -> Unit,
) {
    // A marked row tints its whole card, so a half-marked class is readable
    // from across the room rather than button by button.
    val target = when (mark) {
        Direction.PRESENT, Direction.IN -> presentColor().copy(alpha = 0.12f)
        Direction.ABSENT -> absentColor().copy(alpha = 0.12f)
        else -> MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.35f)
    }
    val container by animateColorAsState(target, label = "rowTint")

    Card(colors = CardDefaults.cardColors(containerColor = container)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Avatar(subject.displayName)
            Column(Modifier.weight(1f)) {
                Text(subject.displayName, fontWeight = FontWeight.Medium)
                subject.externalRef?.takeIf { it.isNotBlank() }?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            MarkButton("Present", mark == Direction.PRESENT, presentColor(), onPresent)
            MarkButton("Absent", mark == Direction.ABSENT, absentColor(), onAbsent)
        }
    }
}

@Composable
private fun Avatar(name: String) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.secondaryContainer,
        modifier = Modifier.size(36.dp),
    ) {
        Column(
            Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                name.trim().take(1).uppercase(),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSecondaryContainer,
            )
        }
    }
}

@Composable
private fun MarkButton(label: String, selected: Boolean, tint: Color, onClick: () -> Unit) {
    if (selected) {
        Button(
            onClick = onClick,
            colors = ButtonDefaults.buttonColors(containerColor = tint, contentColor = Color.White),
        ) { Text(label) }
    } else {
        OutlinedButton(onClick = onClick) { Text(label) }
    }
}
