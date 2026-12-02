package com.wobkot.mobile

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import java.io.File
import java.io.FileInputStream
import java.io.InputStream

enum class PayloadSlot(
    val id: String,
    val assetPath: String,
    val localFileName: String,
    val displayTitle: String
) {
    PS4_PAYLOAD(
        id = "ps4_payload",
        assetPath = "www/src/ps4/payload.bin",
        localFileName = "ps4_payload.bin",
        displayTitle = "PS4 payload.bin"
    ),
    PS5_ELFLDR(
        id = "ps5_elfldr",
        assetPath = "www/src/ps5/elfldr.elf",
        localFileName = "ps5_elfldr.elf",
        displayTitle = "PS5 elfldr.elf"
    ),
    PS5_KEXP(
        id = "ps5_kexp",
        assetPath = "www/src/ps5/kexp.bin",
        localFileName = "ps5_kexp.bin",
        displayTitle = "PS5 kexp.bin"
    );

    companion object {
        fun fromAssetPath(path: String): PayloadSlot? = entries.firstOrNull { it.assetPath == path }
    }
}

data class PayloadSlotStatus(
    val slot: PayloadSlot,
    val isCustom: Boolean,
    val fileName: String?,
    val sizeBytes: Long
)

class PayloadManager(private val context: Context) {

    private val overrideDir: File
        get() = File(context.filesDir, OVERRIDE_DIR_NAME).apply { mkdirs() }

    private val prefs
        get() = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun importFromUri(slot: PayloadSlot, uri: Uri): PayloadSlotStatus {
        val displayName = resolveDisplayName(uri) ?: slot.localFileName
        val targetFile = File(overrideDir, slot.localFileName)
        val tempFile = File(overrideDir, "${slot.localFileName}.tmp")

        context.contentResolver.openInputStream(uri)?.use { input ->
            tempFile.outputStream().use { output ->
                input.copyTo(output)
            }
        } ?: throw IllegalStateException("Unable to open selected file")

        if (targetFile.exists()) {
            targetFile.delete()
        }
        if (!tempFile.renameTo(targetFile)) {
            tempFile.copyTo(targetFile, overwrite = true)
            tempFile.delete()
        }

        prefs.edit().putString(nameKey(slot), displayName).apply()
        return getStatus(slot)
    }

    fun reset(slot: PayloadSlot): PayloadSlotStatus {
        val targetFile = File(overrideDir, slot.localFileName)
        if (targetFile.exists()) {
            targetFile.delete()
        }
        prefs.edit().remove(nameKey(slot)).apply()
        return getStatus(slot)
    }

    fun getStatus(slot: PayloadSlot): PayloadSlotStatus {
        val targetFile = File(overrideDir, slot.localFileName)
        return if (targetFile.exists() && targetFile.isFile) {
            PayloadSlotStatus(
                slot = slot,
                isCustom = true,
                fileName = prefs.getString(nameKey(slot), slot.localFileName),
                sizeBytes = targetFile.length()
            )
        } else {
            PayloadSlotStatus(
                slot = slot,
                isCustom = false,
                fileName = null,
                sizeBytes = 0L
            )
        }
    }

    fun openOverrideIfExists(assetPath: String): InputStream? {
        val slot = PayloadSlot.fromAssetPath(assetPath) ?: return null
        val file = File(overrideDir, slot.localFileName)
        return if (file.exists() && file.isFile) FileInputStream(file) else null
    }

    fun createAssetProvider(): AssetProvider {
        val assets = context.assets
        return AssetProvider { path ->
            openOverrideIfExists(path) ?: assets.open(path)
        }
    }

    fun computeSignature(): String {
        return PayloadSlot.entries.joinToString("|") { slot ->
            val file = File(overrideDir, slot.localFileName)
            if (file.exists() && file.isFile) {
                "${slot.id}:${file.length()}:${file.lastModified()}"
            } else {
                "${slot.id}:builtin"
            }
        }
    }

    fun getEmbeddedPayloadInfo(): String? {
        return try {
            context.assets.open(EMBEDDED_INFO_ASSET)
                .bufferedReader()
                .use { it.readText().trim() }
                .takeIf { it.isNotEmpty() }
        } catch (_: Exception) {
            null
        }
    }

    private fun resolveDisplayName(uri: Uri): String? {
        return context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) cursor.getString(idx) else null
                } else {
                    null
                }
            }
    }

    private fun nameKey(slot: PayloadSlot) = "payload_name_${slot.id}"

    companion object {
        private const val OVERRIDE_DIR_NAME = "custom_payloads"
        private const val PREFS_NAME = "wobkot_payload_prefs"
        private const val EMBEDDED_INFO_ASSET = "payload-info.txt"
    }
}
