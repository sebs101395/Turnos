#!/usr/bin/env bash
# Compila el APK firmado y, si hay un celular/emulador conectado por adb, lo instala.
# Uso (Git Bash): bash scripts/apk.sh
set -e
source "/c/Users/Soporte Inteccon/AndroidDev/env.sh"
cd "$(dirname "$0")/.."
npm run build:web --silent
npx cap sync android > /dev/null
(cd android && ./gradlew assembleRelease --console=plain -q 2>&1 | grep -v '^Note:' || true)
APK=android/app/build/outputs/apk/release/app-release.apk
ls -la "$APK"
if adb get-state > /dev/null 2>&1; then adb install -r "$APK" | tail -1; fi
