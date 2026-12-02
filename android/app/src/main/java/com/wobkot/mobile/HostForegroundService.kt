package com.wobkot.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import java.net.BindException

class HostForegroundService : Service() {

    private var server: WobkotHttpServer? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopServer()
                stopSelf()
                return START_NOT_STICKY
            }

            ACTION_START -> {
                val port = intent.getIntExtra(EXTRA_PORT, ServerUiState.DEFAULT_PORT)
                val useHttps = intent.getBooleanExtra(EXTRA_USE_HTTPS, false)
                startServer(port, useHttps)
                return START_STICKY
            }

            else -> return START_NOT_STICKY
        }
    }

    override fun onDestroy() {
        stopServer()
        super.onDestroy()
    }

    private fun startServer(port: Int, useHttps: Boolean) {
        stopServerInternal()
        createNotificationChannel()

        val initialUrl = NetworkUtils.getPrimaryUrl(useHttps, port)
        startForegroundCompat(buildNotification("Starting on $initialUrl"))

        try {
            val payloadManager = PayloadManager(applicationContext)
            val newServer = WobkotHttpServer(
                assetProvider = payloadManager.createAssetProvider(),
                port = port,
                useHttps = useHttps,
                payloadSignatureProvider = { payloadManager.computeSignature() },
                onLog = { msg -> ServerState.appendLog(msg) }
            )
            newServer.start()
            server = newServer

            ServerState.setRunning(port = port, useHttps = useHttps, buildId = newServer.buildId)
            val activeUrl = ServerState.state.value.primaryUrl?.url ?: initialUrl
            val nm = getSystemService(NotificationManager::class.java)
            nm.notify(NOTIFICATION_ID, buildNotification("Running at $activeUrl"))
        } catch (e: BindException) {
            ServerState.setError("Port $port is already in use")
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        } catch (e: Exception) {
            ServerState.setError(e.message ?: "Failed to start server")
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun stopServer() {
        stopServerInternal()
        ServerState.setStopped()
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    private fun stopServerInternal() {
        server?.stop()
        server = null
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.notification_channel_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.notification_channel_desc)
        }
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(contentText: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPendingIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, HostForegroundService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(contentText)
            .setOngoing(true)
            .setContentIntent(openPendingIntent)
            .addAction(0, getString(R.string.btn_stop), stopPendingIntent)
            .build()
    }

    companion object {
        const val ACTION_START = "com.wobkot.mobile.action.START"
        const val ACTION_STOP = "com.wobkot.mobile.action.STOP"
        const val EXTRA_PORT = "extra_port"
        const val EXTRA_USE_HTTPS = "extra_use_https"

        private const val CHANNEL_ID = "wobkot_host_channel"
        private const val NOTIFICATION_ID = 1001

        fun start(context: Context, port: Int, useHttps: Boolean) {
            val intent = Intent(context, HostForegroundService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_PORT, port)
                putExtra(EXTRA_USE_HTTPS, useHttps)
            }
            context.startForegroundService(intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, HostForegroundService::class.java).apply {
                action = ACTION_STOP
            }
            context.startService(intent)
        }
    }
}
