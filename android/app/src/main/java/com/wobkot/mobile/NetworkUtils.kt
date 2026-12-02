package com.wobkot.mobile

import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Locale

data class HostAddress(
    val ip: String,
    val interfaceName: String,
    val label: String,
    val priority: Int
)

object NetworkUtils {

    fun getLocalAddresses(): List<HostAddress> {
        val results = mutableListOf<HostAddress>()
        val interfaces = try {
            NetworkInterface.getNetworkInterfaces()
        } catch (_: Exception) {
            null
        } ?: return results

        while (interfaces.hasMoreElements()) {
            val iface = interfaces.nextElement()
            val isUp = try {
                iface.isUp && !iface.isLoopback && !iface.isVirtual
            } catch (_: Exception) {
                false
            }
            if (!isUp) continue

            val name = iface.name.orEmpty().lowercase(Locale.US)
            val addresses = iface.inetAddresses
            while (addresses.hasMoreElements()) {
                val addr = addresses.nextElement()
                if (addr is Inet4Address && !addr.isLoopbackAddress && !addr.isLinkLocalAddress) {
                    val ip = addr.hostAddress ?: continue
                    val (label, priority) = classifyInterface(name, ip)
                    results.add(HostAddress(ip = ip, interfaceName = iface.name, label = label, priority = priority))
                }
            }
        }

        return results
            .distinctBy { it.ip }
            .sortedWith(compareBy<HostAddress> { it.priority }.thenBy { it.interfaceName })
    }

    fun buildUrl(useHttps: Boolean, ip: String, port: Int): String {
        val scheme = if (useHttps) "https" else "http"
        return "$scheme://$ip:$port"
    }

    fun getPrimaryUrl(useHttps: Boolean, port: Int): String {
        val ip = getLocalAddresses().firstOrNull()?.ip ?: "127.0.0.1"
        return buildUrl(useHttps, ip, port)
    }

    private fun classifyInterface(name: String, ip: String): Pair<String, Int> {
        return when {
            name.startsWith("ap") ||
                name.startsWith("swlan") ||
                name.startsWith("softap") ||
                name.startsWith("rndis") ||
                name.startsWith("tether") ||
                name == "wlan1" -> "Hotspot" to 1

            name.startsWith("wlan") || name.startsWith("wifi") -> "Wi-Fi" to 2
            name.startsWith("eth") -> "Ethernet" to 3
            isPrivateLanIp(ip) -> "LAN ($name)" to 4
            else -> name.ifEmpty { "Network" } to 5
        }
    }

    private fun isPrivateLanIp(ip: String): Boolean {
        return ip.startsWith("192.168.") ||
            ip.startsWith("10.") ||
            ip.matches(Regex("^172\\.(1[6-9]|2[0-9]|3[0-1])\\..*"))
    }
}
