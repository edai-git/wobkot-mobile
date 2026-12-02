# wobkot-mobile

Updated userland to use newer JSC bugs, packaged with a standalone **Android Host App** (Android 11+), **HTML5 AppCache offline support**, and a **Docker-based APK build pipeline**.

| Console | Supported firmwares |
|:-------:|:-------------------:|
| PS4     | 9.00 - 12.02        |
| PS5     | 3.00 - 13.60        |

## Features (Android Host)

- **Standalone local web host** on Android 11+ (API 30–34) — no PC required, works over Wi-Fi or Android Mobile Hotspot.
- **Start / Stop** controls backed by an Android Foreground Service so the server stays alive in the background or with the screen off.
- **Configurable Port** (default `8080`, range `1024–65535`) and **HTTP / HTTPS toggle** (HTTP by default; optional TLS using `localhost.pem`).
- **Active URL panel** with **Copy**, **Open**, **Refresh IP**, multi-interface detection (Hotspot & Wi-Fi), and **QR Code**.
- **Server Log console** with **Copy** and **Clear** buttons.
- **Custom Payloads page** (SAF document picker) to override `src/ps4/payload.bin`, `src/ps5/elfldr.elf`, or `src/ps5/kexp.bin` from phone storage without rebuilding the APK, plus one-tap **Reset** to built-in payloads.
- **Offline AppCache (`/cache.manifest`)** so PS4/PS5 can cache the exploit and payloads once and reopen offline without staying connected to the host.

## How to use

### Option 1: Android Host App (Android 11+)

1. Build or obtain the APK (`dist/wobkot-release.apk` or `dist/wobkot-debug.apk`) and install it on your Android device.
2. Connect your PS4/PS5 to the same Wi-Fi network (or enable your phone's Mobile Hotspot and connect the console to it).
3. Open **Wobkot Host**, verify the port (default `8080`), and tap **Start**.
   - *(Optional)* Tap **Manage** under **Custom Payloads** to load custom `.bin`/`.elf` payloads from phone storage.
4. Open the console web browser and navigate to the URL shown in the app (e.g., `http://{PHONE_IP}:8080`).

### Option 2: PC Host (`host.py`)

1. Place payloads based on console:
   - For PS5: `elfldr.elf` and `kexp.bin` in `src/ps5/`.
   - For PS4: `payload.bin` in `src/ps4/`.
2. Run:
   ```bash
   py host.py
   ```
3. Open the console web browser and type `https://{PC_IP}`.

### Offline Usage (AppCache)

1. Open the hosted URL on the PS4/PS5 browser and bookmark it.
2. Wait until the console log prints:
   `[+] [cache] Offline cache complete! You can now disconnect and reopen offline.`
3. You can now stop the host or disconnect Wi-Fi and reopen the bookmark offline.
4. Whenever you update the APK or replace a custom payload, `/cache.manifest` updates its signature automatically so the console refreshes its cache on the next connection.

## Building the APK with Docker

No local Android Studio or Android SDK installation is required — only Docker & Docker Compose.

### Embedding payloads at build time

Place payloads either in `src/` (`src/ps4/payload.bin`, `src/ps5/elfldr.elf`, `src/ps5/kexp.bin`) or in `plan/payload/` (`plan/payload/ps4/goldhen.bin`, `plan/payload/ps5/elfldr.elf`, `plan/payload/ps5/kexp.bin`). The Docker build script automatically bundles them into the APK assets and generates `manifest-files.txt` for `/cache.manifest`.

### Build commands

- **Debug APK** (`dist/wobkot-debug.apk`, default):
  ```bash
  docker compose run --rm android-builder
  ```
- **Signed Release APK** (`dist/wobkot-release.apk`):
  ```bash
  docker compose run --rm -e BUILD_TYPE=release android-builder
  ```
- **Both Debug & Signed Release APKs**:
  ```bash
  docker compose run --rm -e BUILD_TYPE=all android-builder
  ```

All builds automatically run `testDebugUnitTest` (HTTP, HTTPS/TLS, `/build.json`, `/cache.manifest`, and payload override tests) before packaging. For release builds, a local keystore (`android/release-keystore.jks`, gitignored) is generated automatically if `RELEASE_STORE_FILE` is not provided; you can also pass custom signing credentials via `RELEASE_STORE_FILE`, `RELEASE_STORE_PASSWORD`, `RELEASE_KEY_ALIAS`, and `RELEASE_KEY_PASSWORD`.

## References

- [CSSFontFace-Exploit](https://github.com/ntfargo/CSSFontFace-Exploit)
- [PS5-Webkit-Execution](https://github.com/ChendoChap/PS5-Webkit-Execution)
- [psfree-lapse](https://github.com/Al-Azif/psfree-lapse)
- [vue-after-free](https://github.com/Vuemony/vue-after-free)
- [PS4-webkit-exploit-6.XX](https://github.com/synacktiv/PS4-webkit-exploit-6.XX)
- [slopkit](https://github.com/jordyidk/slopkit)
- [Relapse-Exploit](https://github.com/ntfargo/Relapse-Exploit)

## Credits

Special thanks to:

- Nathan Fargo [writeup](https://linearfox.com/blog/cssfontface-uaf-playstation)
- nhk
- Dr.Yenyen
- AlAzif
- ArabPixel
- synacktiv [writeup](https://www.synacktiv.com/publications/this-is-for-the-pwners-exploiting-a-webkit-0-day-in-playstation-4)
- cow
- idlesauce
- jordy
- ChendoChap
- sonic-iso
- SISTRo
