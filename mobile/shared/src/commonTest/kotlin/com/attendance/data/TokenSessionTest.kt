package com.attendance.data

import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.startCoroutine
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Runs a suspend block that never actually suspends, to completion, with no
 *  coroutine dependency — the fakes below all return synchronously. */
private fun <T> runSync(block: suspend () -> T): T {
    var result: Result<T>? = null
    block.startCoroutine(Continuation(EmptyCoroutineContext) { result = it })
    return result!!.getOrThrow()
}

private class Unauthorized : Exception()

private class FakeStore(var current: AuthTokens?) : TokenStore {
    var cleared = false
    override fun tokens() = current
    override fun save(tokens: AuthTokens) { current = tokens }
    override fun clear() { current = null; cleared = true }
}

class TokenSessionTest {
    private val is401: (Throwable) -> Boolean = { it is Unauthorized }

    @Test
    fun passesAccessTokenThroughWhenCallSucceeds() {
        val store = FakeStore(AuthTokens("access-1", "refresh-1"))
        val session = TokenSession(store, refresh = { error("should not refresh") }, is401)
        val seen = runSync { session.authed { access -> access } }
        assertEquals("access-1", seen)
    }

    @Test
    fun refreshesOnceAndRetriesOn401() {
        val store = FakeStore(AuthTokens("stale", "refresh-1"))
        var calls = 0
        val session = TokenSession(
            store,
            refresh = { rt ->
                assertEquals("refresh-1", rt)
                AuthTokens("fresh", "refresh-2")
            },
            is401,
        )
        val used = runSync {
            session.authed { access ->
                calls++
                if (calls == 1) throw Unauthorized() else access
            }
        }
        assertEquals(2, calls)                              // retried exactly once
        assertEquals("fresh", used)                         // retry used the new token
        assertEquals(AuthTokens("fresh", "refresh-2"), store.current) // persisted
    }

    @Test
    fun clearsSessionWhenRefreshItselfIs401() {
        val store = FakeStore(AuthTokens("stale", "dead-refresh"))
        val session = TokenSession(store, refresh = { throw Unauthorized() }, is401)
        assertFailsWith<Unauthorized> {
            runSync { session.authed { throw Unauthorized() } }
        }
        assertTrue(store.cleared)
        assertNull(store.current)
    }

    @Test
    fun throwsNotSignedInWhenNoTokens() {
        val store = FakeStore(null)
        val session = TokenSession(store, refresh = { error("n/a") }, is401)
        assertFailsWith<TokenSession.NotSignedIn> {
            runSync { session.authed { "unreachable" } }
        }
    }

    @Test
    fun doesNotRefreshOnNon401Errors() {
        val store = FakeStore(AuthTokens("access-1", "refresh-1"))
        val session = TokenSession(store, refresh = { error("should not refresh") }, is401)
        assertFailsWith<IllegalStateException> {
            runSync { session.authed { throw IllegalStateException("server down") } }
        }
    }
}
