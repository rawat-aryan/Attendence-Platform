package com.attendance.android

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.attendance.data.AttendanceStore
import com.attendance.domain.Direction
import kotlinx.coroutines.delay
import kotlinx.datetime.Clock
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atStartOfDayIn
import kotlinx.datetime.toLocalDateTime

private const val MAX_PIN = 6

private sealed interface Feedback {
    data object Idle : Feedback
    data class Ok(val text: String) : Feedback
    data class Error(val text: String) : Feedback
}

/**
 * PinCapture — self-service kiosk mode. A subject types their PIN; the app
 * resolves it against the local roster (offline), records a self-marked PIN
 * event (IN/OUT toggle), and confirms. Events sync via the normal engine.
 */
@Composable
fun PinCapture(
    store: AttendanceStore,
    onBack: () -> Unit,
    onRecorded: () -> Unit,
    tenantId: String = "demo-tenant",
) {
    val dayStart = remember {
        val tz = TimeZone.currentSystemDefault()
        Clock.System.now().toLocalDateTime(tz).date.atStartOfDayIn(tz)
    }
    var pin by remember { mutableStateOf("") }
    var feedback by remember { mutableStateOf<Feedback>(Feedback.Idle) }

    // Auto-reset after a confirmation so the kiosk is ready for the next person.
    LaunchedEffect(feedback) {
        if (feedback is Feedback.Ok) {
            delay(1800)
            pin = ""
            feedback = Feedback.Idle
        }
    }

    fun submit() {
        if (pin.isEmpty()) return
        val subject = store.findByPinHash(PinHasher.sha256(pin))
        if (subject == null) {
            feedback = Feedback.Error("PIN not recognized")
            pin = ""
            return
        }
        val dir = store.recordPin(tenantId, subject.id, dayStart)
        onRecorded()
        val verb = if (dir == Direction.IN) "Checked in" else "Checked out"
        feedback = Feedback.Ok("${subject.displayName} — $verb")
    }

    Column(
        Modifier.fillMaxSize().statusBarsPadding().padding(16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("PIN check-in", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
            TextButton(onClick = onBack) { Text("Roster") }
        }

        val message = when (val f = feedback) {
            is Feedback.Ok -> f.text
            is Feedback.Error -> f.text
            Feedback.Idle -> "Enter your PIN"
        }
        Text(
            message,
            style = MaterialTheme.typography.titleMedium,
            textAlign = TextAlign.Center,
            color = if (feedback is Feedback.Error) MaterialTheme.colorScheme.error
            else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
        )

        Text(
            if (pin.isEmpty()) "•".repeat(0).ifEmpty { " " } else "•".repeat(pin.length),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.padding(bottom = 24.dp),
        )

        Keypad(
            onDigit = { d -> if (pin.length < MAX_PIN) { pin += d; feedback = Feedback.Idle } },
            onClear = { pin = ""; feedback = Feedback.Idle },
            onSubmit = ::submit,
        )
    }
}

@Composable
private fun Keypad(onDigit: (Char) -> Unit, onClear: () -> Unit, onSubmit: () -> Unit) {
    val rows = listOf("123", "456", "789")
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        rows.forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                row.forEach { c -> KeyButton(c.toString()) { onDigit(c) } }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            KeyButton("Clear", wide = true, onClick = onClear)
            KeyButton("0") { onDigit('0') }
            KeyButton("Enter", wide = true, filled = true, onClick = onSubmit)
        }
    }
}

@Composable
private fun KeyButton(label: String, wide: Boolean = false, filled: Boolean = false, onClick: () -> Unit) {
    val mod = if (wide) Modifier.widthIn(min = 84.dp) else Modifier.size(84.dp)
    if (filled) {
        Button(onClick = onClick, modifier = mod, shape = CircleShape) { Text(label) }
    } else {
        OutlinedButton(
            onClick = onClick,
            modifier = mod,
            shape = CircleShape,
            colors = ButtonDefaults.outlinedButtonColors(),
        ) { Text(label, style = MaterialTheme.typography.titleLarge) }
    }
}
