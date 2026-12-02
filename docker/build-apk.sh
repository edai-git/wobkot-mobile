#!/usr/bin/env bash
set -euo pipefail

WORKSPACE="/workspace"
ANDROID_DIR="${WORKSPACE}/android"
ASSETS_DIR="${ANDROID_DIR}/app/src/main/assets"
WWW_DIR="${ASSETS_DIR}/www"
CERT_DIR="${ASSETS_DIR}/cert"
DIST_DIR="${WORKSPACE}/dist"
BUILD_TYPE="${BUILD_TYPE:-debug}"

echo "==> [1/4] Reading Git commit metadata..."
GIT_COMMIT="$(git -C "${WORKSPACE}" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
echo "    GIT_COMMIT=${GIT_COMMIT}"
echo "    BUILD_TYPE=${BUILD_TYPE}"

echo "==> [2/4] Preparing web assets and payloads..."
rm -rf "${WWW_DIR}" "${CERT_DIR}"
mkdir -p "${WWW_DIR}" "${CERT_DIR}"

cp "${WORKSPACE}/index.html" "${WWW_DIR}/index.html"
cp -R "${WORKSPACE}/src" "${WWW_DIR}/src"

# Embed payloads from plan/payload/ when present
if [ -f "${WORKSPACE}/plan/payload/ps4/goldhen.bin" ]; then
  mkdir -p "${WWW_DIR}/src/ps4"
  cp "${WORKSPACE}/plan/payload/ps4/goldhen.bin" "${WWW_DIR}/src/ps4/payload.bin"
  echo "    Embedded PS4 payload: plan/payload/ps4/goldhen.bin -> src/ps4/payload.bin"
fi

if [ -f "${WORKSPACE}/plan/payload/ps5/elfldr.elf" ]; then
  mkdir -p "${WWW_DIR}/src/ps5"
  cp "${WORKSPACE}/plan/payload/ps5/elfldr.elf" "${WWW_DIR}/src/ps5/elfldr.elf"
  echo "    Embedded PS5 payload: plan/payload/ps5/elfldr.elf -> src/ps5/elfldr.elf"
fi

if [ -f "${WORKSPACE}/plan/payload/ps5/kexp.bin" ]; then
  mkdir -p "${WWW_DIR}/src/ps5"
  cp "${WORKSPACE}/plan/payload/ps5/kexp.bin" "${WWW_DIR}/src/ps5/kexp.bin"
  echo "    Embedded PS5 payload: plan/payload/ps5/kexp.bin -> src/ps5/kexp.bin"
fi

if [ -f "${WORKSPACE}/plan/payload/readme.txt" ]; then
  tr -d '\r' < "${WORKSPACE}/plan/payload/readme.txt" > "${ASSETS_DIR}/payload-info.txt"
  echo "    Embedded payload info: plan/payload/readme.txt -> assets/payload-info.txt"
fi

# Generate file list for HTML5 AppCache (/cache.manifest)
(
  cd "${WWW_DIR}"
  find . -type f ! -name 'manifest-files.txt' ! -name 'cache.manifest' \
    | sed 's|^\./||' \
    | LC_ALL=C sort > "${WWW_DIR}/manifest-files.txt"
)
echo "    Generated manifest-files.txt ($(wc -l < "${WWW_DIR}/manifest-files.txt") entries)"

echo "==> [3/4] Converting localhost.pem to PKCS12 keystore..."
if [ -f "${WORKSPACE}/localhost.pem" ]; then
  openssl pkcs12 -export \
    -in "${WORKSPACE}/localhost.pem" \
    -inkey "${WORKSPACE}/localhost.pem" \
    -out "${CERT_DIR}/keystore.p12" \
    -name wobkot \
    -passout pass:wobkot
  echo "    Generated ${CERT_DIR}/keystore.p12"
else
  echo "    WARNING: localhost.pem not found; HTTPS keystore was not generated."
fi

GRADLE_TASKS=("testDebugUnitTest")
GRADLE_PROPS=("-PGIT_COMMIT=${GIT_COMMIT}")

prepare_release_keystore() {
  local store_file="${RELEASE_STORE_FILE:-${ANDROID_DIR}/release-keystore.jks}"
  local store_pass="${RELEASE_STORE_PASSWORD:-wobkot123}"
  local key_alias="${RELEASE_KEY_ALIAS:-wobkot}"
  local key_pass="${RELEASE_KEY_PASSWORD:-${store_pass}}"

  if [ ! -f "${store_file}" ]; then
    echo "    Generating release keystore at ${store_file}..."
    keytool -genkeypair -v \
      -keystore "${store_file}" \
      -storepass "${store_pass}" \
      -alias "${key_alias}" \
      -keypass "${key_pass}" \
      -keyalg RSA \
      -keysize 2048 \
      -validity 10000 \
      -dname "CN=Wobkot Mobile, OU=Dev, O=Wobkot, L=Local, ST=Local, C=ID" > /dev/null 2>&1
  else
    echo "    Using existing release keystore at ${store_file}"
  fi

  GRADLE_PROPS+=(
    "-PRELEASE_STORE_FILE=${store_file}"
    "-PRELEASE_STORE_PASSWORD=${store_pass}"
    "-PRELEASE_KEY_ALIAS=${key_alias}"
    "-PRELEASE_KEY_PASSWORD=${key_pass}"
  )
}

case "${BUILD_TYPE}" in
  debug)
    GRADLE_TASKS+=("assembleDebug")
    ;;
  release)
    prepare_release_keystore
    GRADLE_TASKS+=("assembleRelease")
    ;;
  all)
    prepare_release_keystore
    GRADLE_TASKS+=("assembleDebug" "assembleRelease")
    ;;
  *)
    echo "ERROR: Invalid BUILD_TYPE='${BUILD_TYPE}'. Expected: debug, release, or all."
    exit 1
    ;;
esac

echo "==> [4/4] Running unit tests and building Android APK (${BUILD_TYPE}) with Gradle..."
cd "${ANDROID_DIR}"
gradle --no-daemon "${GRADLE_TASKS[@]}" "${GRADLE_PROPS[@]}"

mkdir -p "${DIST_DIR}"

if [ -f "${ANDROID_DIR}/app/build/outputs/apk/debug/app-debug.apk" ] && [[ "${BUILD_TYPE}" == "debug" || "${BUILD_TYPE}" == "all" ]]; then
  cp "${ANDROID_DIR}/app/build/outputs/apk/debug/app-debug.apk" "${DIST_DIR}/wobkot-debug.apk"
  echo "==> Debug APK written to dist/wobkot-debug.apk"
  ls -lh "${DIST_DIR}/wobkot-debug.apk"
fi

if [ -f "${ANDROID_DIR}/app/build/outputs/apk/release/app-release.apk" ] && [[ "${BUILD_TYPE}" == "release" || "${BUILD_TYPE}" == "all" ]]; then
  cp "${ANDROID_DIR}/app/build/outputs/apk/release/app-release.apk" "${DIST_DIR}/wobkot-release.apk"
  echo "==> Signed Release APK written to dist/wobkot-release.apk"
  ls -lh "${DIST_DIR}/wobkot-release.apk"
fi
