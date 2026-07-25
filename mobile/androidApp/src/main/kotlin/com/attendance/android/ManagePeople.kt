package com.attendance.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.attendance.data.AttendanceStore
import com.attendance.data.RosterSync
import com.attendance.data.SubjectInDto
import com.attendance.domain.Subject
import kotlinx.coroutines.launch

private const val PIN_LENGTH = 4

/**
 * Admin view of the roster: add a person, deactivate one, and set the
 * device-local self-service PIN.
 *
 * Adding and deactivating go through the API, because the server mints the
 * subject id that every event references — it cannot be invented offline, so
 * these actions need a connection. PINs are the opposite: the server has no PIN
 * column, so setting one is a purely local write and works offline.
 */
@Composable
fun ManagePeople(
    store: AttendanceStore,
    rosterSync: RosterSync,
    tenantId: String,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    val people by remember(tenantId) { store.observeFullRoster(tenantId) }
        .collectAsState(initial = emptyList())

    var addOpen by remember { mutableStateOf(false) }
    var pinFor by remember { mutableStateOf<Subject?>(null) }
    var confirmToggle by remember { mutableStateOf<Subject?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun run(block: suspend () -> RosterSync.Result) {
        if (busy) return
        scope.launch {
            busy = true
            message = when (val r = block()) {
                is RosterSync.Result.Done -> null
                is RosterSync.Result.Failed -> r.error
            }
            busy = false
        }
    }

    Box(modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            message?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            if (people.isEmpty()) {
                Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text("No people yet", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Add the first person whose attendance you want to take.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 88.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(people, key = { it.id }) { person ->
                        PersonRow(
                            person = person,
                            enabled = !busy,
                            onSetPin = { pinFor = person },
                            onToggleActive = { confirmToggle = person },
                        )
                    }
                }
            }
        }

        ExtendedFloatingActionButton(
            onClick = { addOpen = true },
            icon = { Icon(Icons.Default.Add, contentDescription = null) },
            text = { Text("Add person") },
            modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp),
        )
    }

    if (addOpen) {
        AddPersonDialog(
            onDismiss = { addOpen = false },
            onAdd = { name, ref ->
                addOpen = false
                run {
                    rosterSync.create(
                        SubjectInDto(
                            displayName = name,
                            externalRef = ref.ifBlank { null },
                        ),
                    )
                }
            },
        )
    }

    pinFor?.let { person ->
        SetPinDialog(
            person = person,
            onDismiss = { pinFor = null },
            onSave = { pin ->
                val hash = PinHasher.sha256(pin)
                // Two people sharing a PIN would make the keypad resolve to
                // whichever sorts first — refuse rather than mark the wrong one.
                if (store.pinTakenByAnother(hash, person.id)) {
                    message = "That PIN is already used by somebody else."
                } else {
                    store.setPinHash(person.id, hash)
                    message = null
                }
                pinFor = null
            },
            onClear = {
                store.setPinHash(person.id, null)
                pinFor = null
            },
        )
    }

    confirmToggle?.let { person ->
        val deactivating = person.isActive
        AlertDialog(
            onDismissRequest = { confirmToggle = null },
            title = { Text(if (deactivating) "Deactivate ${person.displayName}?" else "Reactivate ${person.displayName}?") },
            text = {
                Text(
                    if (deactivating) {
                        "They come off the roster. Their past attendance is kept — nothing is deleted."
                    } else {
                        "They go back on the roster and can be marked again."
                    }
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmToggle = null
                    run { rosterSync.setActive(person.id, person.displayName, !person.isActive) }
                }) { Text(if (deactivating) "Deactivate" else "Reactivate") }
            },
            dismissButton = {
                TextButton(onClick = { confirmToggle = null }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun PersonRow(
    person: Subject,
    enabled: Boolean,
    onSetPin: () -> Unit,
    onToggleActive: () -> Unit,
) {
    Card {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    person.displayName,
                    fontWeight = FontWeight.Medium,
                    color = if (person.isActive) MaterialTheme.colorScheme.onSurface
                    else MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    buildString {
                        append(person.externalRef?.takeIf { it.isNotBlank() } ?: "No ref")
                        append(" · ")
                        append(if (person.hasPin) "PIN set" else "No PIN")
                        if (!person.isActive) append(" · Inactive")
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            AssistChip(
                onClick = onSetPin,
                enabled = enabled,
                label = { Text(if (person.hasPin) "Change PIN" else "Set PIN") },
            )
            TextButton(onClick = onToggleActive, enabled = enabled) {
                Text(if (person.isActive) "Deactivate" else "Restore")
            }
        }
    }
}

@Composable
private fun AddPersonDialog(onDismiss: () -> Unit, onAdd: (String, String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var ref by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add person") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("Full name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = ref,
                    onValueChange = { ref = it },
                    label = { Text("Roll no. / ID (optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Needs a connection — the server assigns the id that attendance events reference.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = { onAdd(name.trim(), ref.trim()) },
                enabled = name.isNotBlank(),
            ) { Text("Add") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
private fun SetPinDialog(
    person: Subject,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
    onClear: () -> Unit,
) {
    var pin by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("PIN for ${person.displayName}") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = pin,
                    onValueChange = { entered ->
                        pin = entered.filter(Char::isDigit).take(PIN_LENGTH)
                    },
                    label = { Text("$PIN_LENGTH digits") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Stored on this device as a hash — the PIN itself is never saved, " +
                        "and it does not follow the person to another device.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = { onSave(pin) },
                enabled = pin.length == PIN_LENGTH,
            ) { Text("Save") }
        },
        dismissButton = {
            if (person.hasPin) {
                TextButton(onClick = onClear) { Text("Remove PIN") }
            } else {
                TextButton(onClick = onDismiss) { Text("Cancel") }
            }
        },
    )
}
