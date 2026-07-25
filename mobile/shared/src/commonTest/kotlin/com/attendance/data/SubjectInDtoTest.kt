package com.attendance.data

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNamingStrategy
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The server PATCHes with `exclude_unset`, so a field missing from the body is
 * "leave it alone", not "set it to the default". kotlinx.serialization drops
 * defaulted properties unless told otherwise, which once made reactivating a
 * person a silent no-op that still returned 200.
 */
class SubjectInDtoTest {

    // Same configuration ApiClient installs.
    @OptIn(ExperimentalSerializationApi::class)
    private val json = Json {
        ignoreUnknownKeys = true
        namingStrategy = JsonNamingStrategy.SnakeCase
    }

    @Test
    fun reactivatingPutsIsActiveOnTheWire() {
        val body = json.encodeToString(SubjectInDto(displayName = "Asha", isActive = true))
        assertTrue(
            body.contains("\"is_active\":true"),
            "is_active must be sent even when it equals the default, or the " +
                "server's exclude_unset leaves the person deactivated. Got: $body",
        )
    }

    @Test
    fun deactivatingPutsIsActiveOnTheWire() {
        val body = json.encodeToString(SubjectInDto(displayName = "Asha", isActive = false))
        assertTrue(body.contains("\"is_active\":false"), "got: $body")
    }

    @Test
    fun unsetOptionalFieldsStayOffTheWire() {
        // The mirror image: these must NOT be encoded, or a PATCH that only
        // renames somebody would null out their site and phone.
        val body = json.encodeToString(SubjectInDto(displayName = "Asha"))
        assertFalse(body.contains("site_id"), "got: $body")
        assertFalse(body.contains("phone"), "got: $body")
        assertFalse(body.contains("external_ref"), "got: $body")
    }

    @Test
    fun fieldNamesAreSnakeCased() {
        val body = json.encodeToString(
            SubjectInDto(displayName = "Asha", externalRef = "R1"),
        )
        assertTrue(body.contains("\"display_name\":\"Asha\""), "got: $body")
        assertTrue(body.contains("\"external_ref\":\"R1\""), "got: $body")
    }

    @Test
    fun subjectResponseDecodesSnakeCase() {
        val dto = json.decodeFromString<SubjectDto>(
            """{"id":"s1","tenant_id":"t1","display_name":"Asha","site_id":null,
               "external_ref":"R1","phone":null,"is_active":false}""",
        )
        assertEquals("Asha", dto.displayName)
        assertEquals("R1", dto.externalRef)
        assertFalse(dto.isActive)
    }
}
