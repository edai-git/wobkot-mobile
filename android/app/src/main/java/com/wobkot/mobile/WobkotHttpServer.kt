package com.wobkot.mobile

import android.content.res.AssetManager
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.BufferedReader
import java.io.IOException
import java.io.InputStream
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException

fun interface AssetProvider {
    @Throws(IOException::class)
    fun open(path: String): InputStream
}

class WobkotHttpServer(
    private val assetProvider: AssetProvider,
    val port: Int,
    val useHttps: Boolean,
    private val commit: String = BuildConfig.GIT_COMMIT,
    private val payloadSignatureProvider: () -> String = { "builtin" },
    private val onLog: (String) -> Unit = {}
) {
    constructor(
        assets: AssetManager,
        port: Int,
        useHttps: Boolean,
        commit: String = BuildConfig.GIT_COMMIT,
        payloadSignatureProvider: () -> String = { "builtin" },
        onLog: (String) -> Unit = {}
    ) : this(
        assetProvider = AssetProvider { path -> assets.open(path) },
        port = port,
        useHttps = useHttps,
        commit = commit,
        payloadSignatureProvider = payloadSignatureProvider,
        onLog = onLog
    )
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null
    private var workerPool: ExecutorService? = null

    val buildId: String
    private val buildJsonBytes: ByteArray

    init {
        val now = Date()
        val compactTs = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(now)
        val isoTs = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(now)
        buildId = "$compactTs-$commit"

        val json = JSONObject().apply {
            put("id", buildId)
            put("commit", commit)
            put("started_at", isoTs)
        }
        buildJsonBytes = json.toString().toByteArray(StandardCharsets.UTF_8)
    }

    val isRunning: Boolean
        get() = running.get()

    @Throws(IOException::class)
    fun start() {
        if (!running.compareAndSet(false, true)) return

        try {
            val socket = createServerSocket()
            serverSocket = socket
            workerPool = Executors.newCachedThreadPool()

            val proto = if (useHttps) "HTTPS" else "HTTP"
            onLog("Server started ($proto) on 0.0.0.0:$port [build=$buildId]")

            acceptThread = Thread({
                acceptLoop(socket)
            }, "wobkot-accept").apply {
                isDaemon = true
                start()
            }
        } catch (e: Exception) {
            running.set(false)
            cleanup()
            throw e
        }
    }

    fun stop() {
        if (!running.compareAndSet(true, false)) return
        cleanup()
        onLog("Server stopped")
    }

    private fun cleanup() {
        try {
            serverSocket?.close()
        } catch (_: IOException) {
        } finally {
            serverSocket = null
        }

        workerPool?.shutdownNow()
        workerPool = null
        acceptThread = null
    }

    private fun createServerSocket(): ServerSocket {
        val bindAddress = InetSocketAddress(InetAddress.getByName("0.0.0.0"), port)
        return if (useHttps) {
            val sslContext = createSslContext()
            sslContext.serverSocketFactory.createServerSocket().apply {
                reuseAddress = true
                bind(bindAddress, 50)
            }
        } else {
            ServerSocket().apply {
                reuseAddress = true
                bind(bindAddress, 50)
            }
        }
    }

    private fun createSslContext(): SSLContext {
        val password = KEYSTORE_PASSWORD.toCharArray()
        val keyStore = KeyStore.getInstance("PKCS12")
        assetProvider.open(KEYSTORE_ASSET_PATH).use { input ->
            keyStore.load(input, password)
        }
        val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        kmf.init(keyStore, password)

        return SSLContext.getInstance("TLS").apply {
            init(kmf.keyManagers, null, null)
        }
    }

    private fun acceptLoop(socket: ServerSocket) {
        while (running.get()) {
            try {
                val client = socket.accept()
                val pool = workerPool
                if (pool != null && !pool.isShutdown) {
                    pool.execute { handleClient(client) }
                } else {
                    client.close()
                }
            } catch (e: SocketException) {
                if (running.get()) {
                    onLog("Socket error: ${e.message}")
                }
                break
            } catch (e: IOException) {
                if (running.get()) {
                    onLog("Accept error: ${e.message}")
                }
            }
        }
    }

    private fun handleClient(client: Socket) {
        client.use { socket ->
            try {
                socket.soTimeout = SOCKET_TIMEOUT_MS
                val reader = BufferedReader(
                    InputStreamReader(BufferedInputStream(socket.getInputStream()), StandardCharsets.ISO_8859_1)
                )
                val out = BufferedOutputStream(socket.getOutputStream())

                val requestLine = reader.readLine() ?: return
                // Drain request headers
                while (true) {
                    val headerLine = reader.readLine() ?: break
                    if (headerLine.isEmpty()) break
                }

                val parts = requestLine.split(' ')
                if (parts.size < 2) {
                    writeResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad Request".toByteArray(), false)
                    return
                }

                val method = parts[0].uppercase(Locale.US)
                val rawTarget = parts[1]
                val isHead = method == "HEAD"

                if (method != "GET" && !isHead) {
                    writeResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method Not Allowed".toByteArray(), isHead)
                    onLog("$method $rawTarget -> 405")
                    return
                }

                val rawPath = rawTarget.substringBefore('?')
                val decodedPath = try {
                    URLDecoder.decode(rawPath, "UTF-8")
                } catch (_: IllegalArgumentException) {
                    writeResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Invalid URL".toByteArray(), isHead)
                    onLog("$method $rawTarget -> 400")
                    return
                }

                if (decodedPath == "/build.json") {
                    writeResponse(
                        out = out,
                        statusCode = 200,
                        statusText = "OK",
                        contentType = "application/json; charset=utf-8",
                        body = buildJsonBytes,
                        headOnly = isHead,
                        cacheable = false
                    )
                    onLog("$method /build.json -> 200")
                    return
                }

                if (decodedPath == "/cache.manifest") {
                    val manifestBytes = buildCacheManifestBytes()
                    writeResponse(
                        out = out,
                        statusCode = 200,
                        statusText = "OK",
                        contentType = "text/cache-manifest; charset=utf-8",
                        body = manifestBytes,
                        headOnly = isHead,
                        cacheable = false
                    )
                    onLog("$method /cache.manifest -> 200 (${manifestBytes.size} B)")
                    return
                }

                val relativePath = normalizeAssetPath(decodedPath)
                if (relativePath == null) {
                    writeResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Forbidden".toByteArray(), isHead, false)
                    onLog("$method $decodedPath -> 403")
                    return
                }

                val assetBytes = readAssetBytes("$WWW_ROOT/$relativePath")
                if (assetBytes == null) {
                    writeResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Not Found: $decodedPath".toByteArray(), isHead, false)
                    onLog("$method $decodedPath -> 404")
                    return
                }

                val mimeType = guessMimeType(relativePath)
                writeResponse(out, 200, "OK", mimeType, assetBytes, isHead, cacheable = true)
                onLog("$method $decodedPath -> 200 (${assetBytes.size} B)")
            } catch (e: SSLException) {
                // Common when a client probes HTTP on an HTTPS port or rejects self-signed cert
                onLog("TLS error from ${socket.inetAddress?.hostAddress ?: "client"}: ${e.message}")
            } catch (_: IOException) {
                // Client disconnected early
            }
        }
    }

    private fun normalizeAssetPath(decodedPath: String): String? {
        if (decodedPath.contains("..") || decodedPath.contains('\\') || decodedPath.contains('\u0000')) {
            return null
        }
        val trimmed = decodedPath.trimStart('/')
        return if (trimmed.isEmpty()) "index.html" else trimmed
    }

    private fun readAssetBytes(assetPath: String): ByteArray? {
        return try {
            assetProvider.open(assetPath).use { it.readBytes() }
        } catch (_: IOException) {
            null
        }
    }

    private fun buildCacheManifestBytes(): ByteArray {
        val listedFiles = readAssetBytes("$WWW_ROOT/$MANIFEST_FILES_LIST")
            ?.toString(StandardCharsets.UTF_8)
            ?.lineSequence()
            ?.map { it.trim() }
            ?.filter { it.isNotEmpty() }
            ?.toList()
            ?: listOf("index.html", "src/main.js")

        val manifest = buildString {
            append("CACHE MANIFEST\n")
            append("# build=").append(buildId).append('\n')
            append("# payload_sig=").append(payloadSignatureProvider()).append("\n\n")
            append("CACHE:\n")
            append("build.json\n")
            for (file in listedFiles) {
                append(file).append('\n')
            }
            append("\nNETWORK:\n*\n\n")
            append("FALLBACK:\n")
            append("src/runtime/worker.js src/runtime/worker.js\n")
        }
        return manifest.toByteArray(StandardCharsets.UTF_8)
    }

    private fun writeResponse(
        out: BufferedOutputStream,
        statusCode: Int,
        statusText: String,
        contentType: String,
        body: ByteArray,
        headOnly: Boolean,
        cacheable: Boolean = false
    ) {
        val headers = buildString {
            append("HTTP/1.1 ").append(statusCode).append(' ').append(statusText).append("\r\n")
            append("Content-Type: ").append(contentType).append("\r\n")
            append("Content-Length: ").append(body.size).append("\r\n")
            if (cacheable) {
                append("Cache-Control: public, max-age=3600\r\n")
            } else {
                append("Cache-Control: no-store, no-cache, must-revalidate, max-age=0\r\n")
                append("Pragma: no-cache\r\n")
                append("Expires: 0\r\n")
            }
            append("X-Build-Id: ").append(buildId).append("\r\n")
            append("Connection: close\r\n")
            append("\r\n")
        }
        out.write(headers.toByteArray(StandardCharsets.ISO_8859_1))
        if (!headOnly && body.isNotEmpty()) {
            out.write(body)
        }
        out.flush()
    }

    private fun guessMimeType(path: String): String {
        val lower = path.lowercase(Locale.US)
        return when {
            lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html; charset=utf-8"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript; charset=utf-8"
            lower.endsWith(".json") -> "application/json; charset=utf-8"
            lower.endsWith(".css") -> "text/css; charset=utf-8"
            lower.endsWith(".txt") -> "text/plain; charset=utf-8"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".ico") -> "image/x-icon"
            lower.endsWith(".wasm") -> "application/wasm"
            lower.endsWith(".bin") || lower.endsWith(".elf") -> "application/octet-stream"
            else -> "application/octet-stream"
        }
    }

    companion object {
        private const val WWW_ROOT = "www"
        private const val MANIFEST_FILES_LIST = "manifest-files.txt"
        private const val KEYSTORE_ASSET_PATH = "cert/keystore.p12"
        private const val KEYSTORE_PASSWORD = "wobkot"
        private const val SOCKET_TIMEOUT_MS = 15_000
    }
}
