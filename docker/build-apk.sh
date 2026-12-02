#!/usr/bin/env bash
set -euo pipefail

WORKSPACE="/workspace"
ANDROID_DIR="${WORKSPACE}/android"
ASSETS_DIR="${ANDROID_DIR}/app/src/main/assets"
WWW_DIR="${ASSETS_DIR}/www"
CERT_DIR="${ASSETS_DIR}/cert"
DIST_DIR="${WORKSPACE}/dist"

echo "==> [1/4] Reading Git commit metadata..."
GIT_COMMIT="$(git -C "${WORKSPACE}" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
echo "    GIT_COMMIT=${GIT_COMMIT}"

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

echo "==> [4/4] Building Android Debug APK with Gradle..."
cd "${ANDROID_DIR}"
gradle --no-daemon assembleDebug -PGIT_COMMIT="${GIT_COMMIT}"

mkdir -p "${DIST_DIR}"
cp "${ANDROID_DIR}/app/build/outputs/apk/debug/app-debug.apk" "${DIST_DIR}/wobkot-debug.apk"
echo "==> Done! APK written to dist/wobkot-debug.apk"
ls -lh "${DIST_DIR}/wobkot-debug.apk"
