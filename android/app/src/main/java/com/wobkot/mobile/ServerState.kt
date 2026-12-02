package com.wobkot.mobile

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class ServerUrlEntry(
    val label: String,
    val url: String
)

data class ServerUiState(
    val isRunning: Boolean = false,
    val port: Int = DEFAULT_PORT,
    val useHttps: Boolean = false,
    val buildId: String = "",
    val urls: List<ServerUrlEntry> = emptyList(),
    val lastError: String? = null,
    val logs: List<String> = emptyList()
) {
    val primaryUrl: ServerUrlEntry?
        get() = urls.firstOrNull()

    companion object {
        const val DEFAULT_PORT = 8080
    }
}

object ServerState {
    private const val MAX_LOGS = 200
    private val _state = MutableStateFlow(ServerUiState())
    val state: StateFlow<ServerUiState> = _state.asStateFlow()

    fun setRunning(port: Int, useHttps: Boolean, buildId: String) {
        val urls = resolveUrls(useHttps, port)
        _state.update {
            it.copy(
                isRunning = true,
                port = port,
                useHttps = useHttps,
                buildId = buildId,
                urls = urls,
                lastError = null
            )
        }
    }

    fun setStopped() {
        _state.update {
            it.copy(
                isRunning = false,
                urls = emptyList()
            )
        }
    }

    fun setError(message: String) {
        appendLog("ERROR: $message")
        _state.update {
            it.copy(
                isRunning = false,
                urls = emptyList(),
                lastError = message
            )
        }
    }

    fun clearError() {
        _state.update { it.copy(lastError = null) }
    }

    fun refreshUrls() {
        _state.update { current ->
            if (!current.isRunning) {
                current
            } else {
                current.copy(urls = resolveUrls(current.useHttps, current.port))
            }
        }
    }

    fun appendLog(message: String) {
        val ts = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        val entry = "[$ts] $message"
        _state.update { current ->
            val updated = (current.logs + entry).takeLast(MAX_LOGS)
            current.copy(logs = updated)
        }
    }

    fun clearLogs() {
        _state.update { it.copy(logs = emptyList()) }
    }

    private fun resolveUrls(useHttps: Boolean, port: Int): List<ServerUrlEntry> {
        val addresses = NetworkUtils.getLocalAddresses()
        if (addresses.isEmpty()) {
            return listOf(
                ServerUrlEntry(
                    label = "Local (No Wi-Fi/Hotspot)",
                    url = NetworkUtils.buildUrl(useHttps, "127.0.0.1", port)
                )
            )
        }
        return addresses.map { addr ->
            ServerUrlEntry(
                label = addr.label,
                url = NetworkUtils.buildUrl(useHttps, addr.ip, port)
            )
        }
    }
}
