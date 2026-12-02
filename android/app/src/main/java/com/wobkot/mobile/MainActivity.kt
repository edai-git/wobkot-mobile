package com.wobkot.mobile

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.format.Formatter
import android.view.View
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.wobkot.mobile.databinding.ActivityMainBinding
import kotlinx.coroutines.launch

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var payloadManager: PayloadManager

    private var pendingStartConfig: Pair<Int, Boolean>? = null
    private var pendingPayloadSlot: PayloadSlot? = null
    private var lastQrUrl: String? = null

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        // Proceed starting server regardless of whether notification permission was granted.
        pendingStartConfig?.let { (port, useHttps) ->
            pendingStartConfig = null
            HostForegroundService.start(this, port, useHttps)
        }
    }

    private val payloadPickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        val slot = pendingPayloadSlot
        pendingPayloadSlot = null
        if (slot == null || uri == null) return@registerForActivityResult

        try {
            val status = payloadManager.importFromUri(slot, uri)
            val name = status.fileName ?: slot.localFileName
            ServerState.appendLog("Custom payload set for ${slot.displayTitle}: $name (${status.sizeBytes} B)")
            Toast.makeText(
                this,
                getString(R.string.toast_payload_updated, slot.displayTitle, name),
                Toast.LENGTH_SHORT
            ).show()
            renderPayloadStatuses()
        } catch (e: Exception) {
            Toast.makeText(
                this,
                getString(R.string.toast_payload_error, e.message ?: "unknown error"),
                Toast.LENGTH_LONG
            ).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        payloadManager = PayloadManager(applicationContext)
        binding.tvBuildCommit.text = getString(R.string.build_commit_label, BuildConfig.GIT_COMMIT)

        loadPreferences()
        setupListeners()
        renderPayloadStatuses()
        observeServerState()
    }

    private fun loadPreferences() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val savedPort = prefs.getInt(KEY_PORT, ServerUiState.DEFAULT_PORT)
        val savedHttps = prefs.getBoolean(KEY_USE_HTTPS, true)

        binding.etPort.setText(savedPort.toString())
        binding.switchHttps.isChecked = savedHttps
    }

    private fun savePreferences(port: Int, useHttps: Boolean) {
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putInt(KEY_PORT, port)
            .putBoolean(KEY_USE_HTTPS, useHttps)
            .apply()
    }

    private fun setupListeners() {
        binding.btnStart.setOnClickListener {
            val portText = binding.etPort.text?.toString()?.trim().orEmpty()
            val port = portText.toIntOrNull()
            if (port == null || port !in MIN_PORT..MAX_PORT) {
                binding.tilPort.error = getString(R.string.error_invalid_port)
                return@setOnClickListener
            }

            binding.tilPort.error = null
            ServerState.clearError()

            val useHttps = binding.switchHttps.isChecked
            savePreferences(port, useHttps)
            startServerWithNotificationCheck(port, useHttps)
        }

        binding.btnStop.setOnClickListener {
            HostForegroundService.stop(this)
        }

        binding.btnCopyUrl.setOnClickListener {
            val url = ServerState.state.value.primaryUrl?.url ?: return@setOnClickListener
            copyToClipboard(url)
        }

        binding.btnOpenUrl.setOnClickListener {
            val url = ServerState.state.value.primaryUrl?.url ?: return@setOnClickListener
            openInBrowser(url)
        }

        binding.btnRefreshIp.setOnClickListener {
            ServerState.refreshUrls()
        }

        binding.btnClearLogs.setOnClickListener {
            ServerState.clearLogs()
        }

        // Custom payload pickers & resets
        binding.btnPickPs4Payload.setOnClickListener { launchPayloadPicker(PayloadSlot.PS4_PAYLOAD) }
        binding.btnResetPs4Payload.setOnClickListener { resetPayloadSlot(PayloadSlot.PS4_PAYLOAD) }

        binding.btnPickPs5Elf.setOnClickListener { launchPayloadPicker(PayloadSlot.PS5_ELFLDR) }
        binding.btnResetPs5Elf.setOnClickListener { resetPayloadSlot(PayloadSlot.PS5_ELFLDR) }

        binding.btnPickPs5Kexp.setOnClickListener { launchPayloadPicker(PayloadSlot.PS5_KEXP) }
        binding.btnResetPs5Kexp.setOnClickListener { resetPayloadSlot(PayloadSlot.PS5_KEXP) }
    }

    private fun launchPayloadPicker(slot: PayloadSlot) {
        pendingPayloadSlot = slot
        payloadPickerLauncher.launch(arrayOf("*/*"))
    }

    private fun resetPayloadSlot(slot: PayloadSlot) {
        payloadManager.reset(slot)
        ServerState.appendLog("Reset ${slot.displayTitle} to built-in payload")
        Toast.makeText(
            this,
            getString(R.string.toast_payload_reset, slot.displayTitle),
            Toast.LENGTH_SHORT
        ).show()
        renderPayloadStatuses()
    }

    private fun renderPayloadStatuses() {
        bindPayloadRow(
            status = payloadManager.getStatus(PayloadSlot.PS4_PAYLOAD),
            statusView = binding.tvPs4PayloadStatus,
            resetButton = binding.btnResetPs4Payload
        )
        bindPayloadRow(
            status = payloadManager.getStatus(PayloadSlot.PS5_ELFLDR),
            statusView = binding.tvPs5ElfStatus,
            resetButton = binding.btnResetPs5Elf
        )
        bindPayloadRow(
            status = payloadManager.getStatus(PayloadSlot.PS5_KEXP),
            statusView = binding.tvPs5KexpStatus,
            resetButton = binding.btnResetPs5Kexp
        )
    }

    private fun bindPayloadRow(
        status: PayloadSlotStatus,
        statusView: android.widget.TextView,
        resetButton: View
    ) {
        if (status.isCustom) {
            val formattedSize = Formatter.formatShortFileSize(this, status.sizeBytes)
            statusView.text = getString(
                R.string.payload_status_custom,
                status.fileName ?: status.slot.localFileName,
                formattedSize
            )
            resetButton.isEnabled = true
        } else {
            statusView.text = getString(R.string.payload_status_builtin)
            resetButton.isEnabled = false
        }
    }

    private fun startServerWithNotificationCheck(port: Int, useHttps: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED

            if (!granted) {
                pendingStartConfig = port to useHttps
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                return
            }
        }
        HostForegroundService.start(this, port, useHttps)
    }

    private fun observeServerState() {
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                ServerState.state.collect { uiState ->
                    renderState(uiState)
                }
            }
        }
    }

    private fun renderState(state: ServerUiState) {
        val running = state.isRunning

        binding.tvStatusBadge.text = getString(
            if (running) R.string.status_running else R.string.status_stopped
        )
        binding.tvStatusBadge.setBackgroundColor(
            ContextCompat.getColor(
                this,
                if (running) R.color.status_running_bg else R.color.status_stopped_bg
            )
        )

        binding.btnStart.isEnabled = !running
        binding.btnStop.isEnabled = running
        binding.etPort.isEnabled = !running
        binding.switchHttps.isEnabled = !running

        if (state.lastError != null) {
            binding.tvErrorBanner.text = state.lastError
            binding.tvErrorBanner.visibility = View.VISIBLE
        } else {
            binding.tvErrorBanner.visibility = View.GONE
        }

        val primary = state.primaryUrl
        if (running && primary != null) {
            binding.tvUrlLabel.text = primary.label
            binding.tvUrlLabel.visibility = View.VISIBLE
            binding.tvPrimaryUrl.text = primary.url
            binding.btnCopyUrl.isEnabled = true
            binding.btnOpenUrl.isEnabled = true
            binding.btnRefreshIp.isEnabled = true

            val extras = state.urls.drop(1)
            if (extras.isNotEmpty()) {
                val formatted = extras.joinToString("\n") { "${it.label}: ${it.url}" }
                binding.tvOtherUrls.text = getString(R.string.other_urls_prefix, formatted)
                binding.tvOtherUrls.visibility = View.VISIBLE
            } else {
                binding.tvOtherUrls.visibility = View.GONE
            }

            if (lastQrUrl != primary.url) {
                lastQrUrl = primary.url
                val bmp = QrCodeGenerator.generate(primary.url, 512)
                if (bmp != null) {
                    binding.ivQrCode.setImageBitmap(bmp)
                    binding.qrContainer.visibility = View.VISIBLE
                } else {
                    binding.qrContainer.visibility = View.GONE
                }
            }
        } else {
            binding.tvUrlLabel.visibility = View.GONE
            binding.tvPrimaryUrl.text = getString(R.string.link_placeholder)
            binding.btnCopyUrl.isEnabled = false
            binding.btnOpenUrl.isEnabled = false
            binding.btnRefreshIp.isEnabled = false
            binding.tvOtherUrls.visibility = View.GONE
            binding.qrContainer.visibility = View.GONE
            lastQrUrl = null
        }

        binding.tvLogs.text = if (state.logs.isEmpty()) {
            getString(R.string.log_empty)
        } else {
            state.logs.joinToString("\n")
        }
    }

    private fun copyToClipboard(url: String) {
        val clipboard = getSystemService(ClipboardManager::class.java)
        clipboard.setPrimaryClip(ClipData.newPlainText("Wobkot URL", url))
        Toast.makeText(this, getString(R.string.toast_url_copied, url), Toast.LENGTH_SHORT).show()
    }

    private fun openInBrowser(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, getString(R.string.toast_no_browser), Toast.LENGTH_SHORT).show()
        }
    }

    companion object {
        private const val PREFS_NAME = "wobkot_prefs"
        private const val KEY_PORT = "port"
        private const val KEY_USE_HTTPS = "use_https"
        private const val MIN_PORT = 1024
        private const val MAX_PORT = 65535
    }
}
