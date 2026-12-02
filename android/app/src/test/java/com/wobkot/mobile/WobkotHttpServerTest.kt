package com.wobkot.mobile

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.ServerSocket
import java.net.URL
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

class WobkotHttpServerTest {

    private val assetsRoot = File("src/main/assets")

    private val fileAssetProvider = AssetProvider { path ->
        val file = File(assetsRoot, path)
        if (!file.exists() || !file.isFile) {
            throw FileNotFoundException(path)
        }
        FileInputStream(file)
    }

    private fun findFreePort(): Int = ServerSocket(0).use { it.localPort }

    private fun trustAllSslContext(): SSLContext {
        val trustAll = arrayOf<TrustManager>(object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) = Unit
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        })
        return SSLContext.getInstance("TLS").apply {
            init(null, trustAll, SecureRandom())
        }
    }

    @Test
    fun httpEndpointsHeadersAndPayloadsWork() {
        val port = findFreePort()
        val server = WobkotHttpServer(
            assetProvider = fileAssetProvider,
            port = port,
            useHttps = false,
            commit = "test123"
        )
        server.start()
        try {
            // 1. Root index.html + cacheable header + AppCache manifest attribute + X-Build-Id
            val rootConn = URL("http://127.0.0.1:$port/").openConnection() as HttpURLConnection
            assertEquals(200, rootConn.responseCode)
            assertEquals("text/html; charset=utf-8", rootConn.getHeaderField("Content-Type"))
            assertEquals("public, max-age=3600", rootConn.getHeaderField("Cache-Control"))
            assertEquals(server.buildId, rootConn.getHeaderField("X-Build-Id"))
            val indexBody = rootConn.inputStream.bufferedReader().readText()
            assertTrue(indexBody.contains("<html manifest=\"cache.manifest\">"))
            assertTrue(indexBody.contains("<title>Wobkot</title>"))
            rootConn.disconnect()

            // 1b. /cache.manifest (AppCache offline manifest)
            val manifestConn = URL("http://127.0.0.1:$port/cache.manifest").openConnection() as HttpURLConnection
            assertEquals(200, manifestConn.responseCode)
            assertEquals("text/cache-manifest; charset=utf-8", manifestConn.getHeaderField("Content-Type"))
            assertEquals(
                "no-store, no-cache, must-revalidate, max-age=0",
                manifestConn.getHeaderField("Cache-Control")
            )
            val manifestBody = manifestConn.inputStream.bufferedReader().readText()
            assertTrue(manifestBody.startsWith("CACHE MANIFEST\n"))
            assertTrue(manifestBody.contains("index.html\n"))
            assertTrue(manifestBody.contains("build.json\n"))
            assertTrue(manifestBody.contains("src/main.js\n"))
            assertTrue(manifestBody.contains("src/ps4/payload.bin\n"))
            assertTrue(manifestBody.contains("src/ps5/elfldr.elf\n"))
            assertTrue(manifestBody.contains("src/ps5/kexp.bin\n"))
            assertTrue(manifestBody.contains("FALLBACK:\nsrc/runtime/worker.js src/runtime/worker.js"))
            manifestConn.disconnect()

            // 2. /build.json (non-cacheable metadata)
            val buildConn = URL("http://127.0.0.1:$port/build.json").openConnection() as HttpURLConnection
            assertEquals(200, buildConn.responseCode)
            assertEquals("application/json; charset=utf-8", buildConn.getHeaderField("Content-Type"))
            assertEquals(
                "no-store, no-cache, must-revalidate, max-age=0",
                buildConn.getHeaderField("Cache-Control")
            )
            val json = JSONObject(buildConn.inputStream.bufferedReader().readText())
            assertEquals(server.buildId, json.getString("id"))
            assertEquals("test123", json.getString("commit"))
            assertNotNull(json.optString("started_at"))
            buildConn.disconnect()

            // 3. Query string stripping (worker.js?mode=test)
            val workerConn = URL("http://127.0.0.1:$port/src/runtime/worker.js?mode=test&run_id=1")
                .openConnection() as HttpURLConnection
            assertEquals(200, workerConn.responseCode)
            assertEquals("application/javascript; charset=utf-8", workerConn.getHeaderField("Content-Type"))
            workerConn.disconnect()

            // 4. Embedded PS4 & PS5 payloads
            val ps4Conn = URL("http://127.0.0.1:$port/src/ps4/payload.bin").openConnection() as HttpURLConnection
            assertEquals(200, ps4Conn.responseCode)
            assertEquals("application/octet-stream", ps4Conn.getHeaderField("Content-Type"))
            assertEquals(297496, ps4Conn.inputStream.readBytes().size)
            ps4Conn.disconnect()

            val ps5ElfConn = URL("http://127.0.0.1:$port/src/ps5/elfldr.elf").openConnection() as HttpURLConnection
            assertEquals(200, ps5ElfConn.responseCode)
            assertEquals(394568, ps5ElfConn.inputStream.readBytes().size)
            ps5ElfConn.disconnect()

            val ps5KexpConn = URL("http://127.0.0.1:$port/src/ps5/kexp.bin").openConnection() as HttpURLConnection
            assertEquals(200, ps5KexpConn.responseCode)
            assertEquals(18208, ps5KexpConn.inputStream.readBytes().size)
            ps5KexpConn.disconnect()

            // 5. 404 Not Found
            val notFoundConn = URL("http://127.0.0.1:$port/does-not-exist").openConnection() as HttpURLConnection
            assertEquals(404, notFoundConn.responseCode)
            notFoundConn.disconnect()

            // 6. 405 Method Not Allowed
            val postConn = (URL("http://127.0.0.1:$port/").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
            }
            assertEquals(405, postConn.responseCode)
            postConn.disconnect()
        } finally {
            server.stop()
            assertFalse(server.isRunning)
        }
    }

    @Test
    fun httpsServerServesWithBundledKeystore() {
        val port = findFreePort()
        val server = WobkotHttpServer(
            assetProvider = fileAssetProvider,
            port = port,
            useHttps = true,
            commit = "tls123"
        )
        server.start()
        try {
            val sslContext = trustAllSslContext()
            val conn = (URL("https://127.0.0.1:$port/build.json").openConnection() as HttpsURLConnection).apply {
                sslSocketFactory = sslContext.socketFactory
                setHostnameVerifier { _, _ -> true }
            }
            assertEquals(200, conn.responseCode)
            assertEquals(server.buildId, conn.getHeaderField("X-Build-Id"))
            val json = JSONObject(conn.inputStream.bufferedReader().readText())
            assertEquals("tls123", json.getString("commit"))
            conn.disconnect()
        } finally {
            server.stop()
        }
    }

    @Test
    fun customPayloadOverrideTakesPrecedenceOverBuiltIn() {
        val customBytes = "CUSTOM-GOLDHEN-PAYLOAD".toByteArray()
        val port = findFreePort()
        val overridingProvider = AssetProvider { path ->
            if (path == PayloadSlot.PS4_PAYLOAD.assetPath) {
                customBytes.inputStream()
            } else {
                fileAssetProvider.open(path)
            }
        }
        val server = WobkotHttpServer(
            assetProvider = overridingProvider,
            port = port,
            useHttps = false,
            commit = "ovr123"
        )
        server.start()
        try {
            val conn = URL("http://127.0.0.1:$port/src/ps4/payload.bin").openConnection() as HttpURLConnection
            assertEquals(200, conn.responseCode)
            assertEquals("CUSTOM-GOLDHEN-PAYLOAD", conn.inputStream.bufferedReader().readText())
            conn.disconnect()
        } finally {
            server.stop()
        }
    }
}
