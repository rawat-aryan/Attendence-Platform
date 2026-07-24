package com.attendance.data

import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNamingStrategy

/**
 * Ktor client to the single shared backend API. The engine is resolved per
 * platform (OkHttp on Android, Darwin on iOS) from the classpath — no engine
 * is named here, which keeps this file common.
 */
class ApiClient(private val baseUrl: String) {

    @OptIn(ExperimentalSerializationApi::class)
    private val http = HttpClient {
        expectSuccess = true // non-2xx throws, so the caller treats it as a sync failure
        install(ContentNegotiation) {
            json(Json {
                ignoreUnknownKeys = true
                namingStrategy = JsonNamingStrategy.SnakeCase
            })
        }
    }

    /** Push a batch of offline events. Idempotent server-side (client id is the key). */
    suspend fun syncEvents(body: SyncInDto, token: String): SyncOutDto =
        http.post("$baseUrl/api/v1/sync/events") {
            header(HttpHeaders.Authorization, "Bearer $token")
            contentType(ContentType.Application.Json)
            setBody(body)
        }.body()

    fun close() = http.close()
}
