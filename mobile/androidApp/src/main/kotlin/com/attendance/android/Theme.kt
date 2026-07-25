package com.attendance.android

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/**
 * The brand, matched to the web console's `--brand-hue: 272` in
 * web/src/index.css. Deliberately *not* Material You dynamic colour: a shared
 * kiosk tablet picking up whatever wallpaper the last person set is not a brand.
 */
private val BrandPrimary = Color(0xFF5B4BD6)
private val BrandPrimaryDark = Color(0xFF9E92FF)

// Status colours carry meaning (present / absent) and stay constant across
// themes-with-tints, so they are named here rather than derived from primary.
val PresentGreen = Color(0xFF1B8A5A)
val PresentGreenDark = Color(0xFF5FD3A0)
val AbsentRed = Color(0xFFC0392F)
val AbsentRedDark = Color(0xFFFF8A80)

private val LightColors = lightColorScheme(
    primary = BrandPrimary,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE4E0FF),
    onPrimaryContainer = Color(0xFF1B1148),
    secondary = Color(0xFF5D5C72),
    secondaryContainer = Color(0xFFE3E0F9),
    onSecondaryContainer = Color(0xFF1A1A2C),
    background = Color(0xFFFCFBFF),
    onBackground = Color(0xFF1B1B21),
    surface = Color(0xFFFCFBFF),
    onSurface = Color(0xFF1B1B21),
    surfaceVariant = Color(0xFFE5E1EC),
    onSurfaceVariant = Color(0xFF48454F),
    outline = Color(0xFF79767F),
    outlineVariant = Color(0xFFCAC5D0),
    error = AbsentRed,
    onError = Color.White,
)

private val DarkColors = darkColorScheme(
    primary = BrandPrimaryDark,
    onPrimary = Color(0xFF2A1D6B),
    primaryContainer = Color(0xFF423495),
    onPrimaryContainer = Color(0xFFE4E0FF),
    secondary = Color(0xFFC6C3DC),
    secondaryContainer = Color(0xFF454458),
    onSecondaryContainer = Color(0xFFE3E0F9),
    background = Color(0xFF131318),
    onBackground = Color(0xFFE5E1E9),
    surface = Color(0xFF131318),
    onSurface = Color(0xFFE5E1E9),
    surfaceVariant = Color(0xFF48454F),
    onSurfaceVariant = Color(0xFFCAC5D0),
    outline = Color(0xFF938F99),
    outlineVariant = Color(0xFF48454F),
    error = AbsentRedDark,
    onError = Color(0xFF5F1412),
)

/** Slightly tighter and heavier than the M3 defaults. These screens are read at
 *  arm's length in a noisy room, not on a desk. */
private val AppTypography = Typography().run {
    copy(
        headlineSmall = headlineSmall.copy(fontWeight = FontWeight.SemiBold, letterSpacing = (-0.4).sp),
        titleLarge = titleLarge.copy(fontWeight = FontWeight.SemiBold),
        titleMedium = titleMedium.copy(fontWeight = FontWeight.SemiBold),
        bodyLarge = bodyLarge.copy(fontSize = 16.sp),
        labelLarge = labelLarge.copy(fontWeight = FontWeight.SemiBold),
    )
}

/** Digits that do not jitter — counts and PIN dots sit in fixed columns. */
val TabularNumbers = TextStyle(fontFeatureSettings = "tnum")

@Composable
fun AttendanceTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = AppTypography,
        content = content,
    )
}

/** Present/absent tints resolved for the current theme. */
@Composable
fun presentColor(): Color = if (isSystemInDarkTheme()) PresentGreenDark else PresentGreen

@Composable
fun absentColor(): Color = if (isSystemInDarkTheme()) AbsentRedDark else AbsentRed
