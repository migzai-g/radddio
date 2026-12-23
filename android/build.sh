#!/bin/sh
# Gera android/radddio.apk sem Android Studio.
# Ubuntu/Debian: sudo apt install default-jdk aapt apksigner zipalign dalvik-exchange android-sdk-platform-23
set -e
cd "$(dirname "$0")"
JAR="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

javac --release 8 -classpath "$JAR" -d "$OUT/classes" src/dev/migzai/radddio/*.java
dalvik-exchange --dex --min-sdk-version=24 --output="$OUT/classes.dex" "$OUT/classes"
aapt package -f -M AndroidManifest.xml -S res -I "$JAR" -F "$OUT/app.apk"
(cd "$OUT" && aapt add app.apk classes.dex >/dev/null)
zipalign -f 4 "$OUT/app.apk" "$OUT/aligned.apk"

# a mesma chave precisa assinar as próximas versões, senão o Android recusa a atualização
[ -f radddio.keystore ] || keytool -genkeypair -keystore radddio.keystore -alias radddio \
  -keyalg RSA -keysize 2048 -validity 10000 -storepass radddio -keypass radddio -dname CN=radddio
apksigner sign --ks radddio.keystore --ks-pass pass:radddio --out radddio.apk "$OUT/aligned.apk"
rm -f radddio.apk.idsig
echo "pronto: android/radddio.apk"
