package com.wobkot.mobile

import android.os.Bundle
import android.text.format.Formatter
import android.view.View
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import com.wobkot.mobile.databinding.ActivityPayloadsBinding

class PayloadsActivity : AppCompatActivity() {

    private lateinit var binding: ActivityPayloadsBinding
    private lateinit var payloadManager: PayloadManager
    private var pendingPayloadSlot: PayloadSlot? = null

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
        binding = ActivityPayloadsBinding.inflate(layoutInflater)
        setContentView(binding.root)

        payloadManager = PayloadManager(applicationContext)

        binding.toolbar.setNavigationOnClickListener { finish() }

        binding.btnPickPs4Payload.setOnClickListener { launchPayloadPicker(PayloadSlot.PS4_PAYLOAD) }
        binding.btnResetPs4Payload.setOnClickListener { resetPayloadSlot(PayloadSlot.PS4_PAYLOAD) }

        binding.btnPickPs5Elf.setOnClickListener { launchPayloadPicker(PayloadSlot.PS5_ELFLDR) }
        binding.btnResetPs5Elf.setOnClickListener { resetPayloadSlot(PayloadSlot.PS5_ELFLDR) }

        binding.btnPickPs5Kexp.setOnClickListener { launchPayloadPicker(PayloadSlot.PS5_KEXP) }
        binding.btnResetPs5Kexp.setOnClickListener { resetPayloadSlot(PayloadSlot.PS5_KEXP) }

        val embeddedInfo = payloadManager.getEmbeddedPayloadInfo()
        if (embeddedInfo != null) {
            binding.tvEmbeddedPayloadInfo.text = getString(R.string.embedded_payload_info_prefix, embeddedInfo)
            binding.tvEmbeddedPayloadInfo.visibility = View.VISIBLE
        }

        renderPayloadStatuses()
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
        statusView: TextView,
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
}
