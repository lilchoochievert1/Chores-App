#!/bin/sh
# Builds widget/chores-widget.apk with the Android SDK tools (no Gradle).
# The signing key lives outside the repo; keep it, or phones can't update the app in place.
set -e
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
BT="$SDK/build-tools/35.0.0"
JAR="$SDK/platforms/android-35/android.jar"
export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home)}"
export PATH="$JAVA_HOME/bin:$PATH"
KS="$HOME/.chores-widget.keystore"
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -storepass choreswidget -keypass choreswidget -alias w -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Home chores widget"
OUT="$(mktemp -d)"
"$BT/aapt2" compile --dir res -o "$OUT/res.zip"
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml --java "$OUT/gen" -o "$OUT/base.apk" "$OUT/res.zip"
javac -nowarn --release 11 -cp "$JAR" -d "$OUT/classes" $(find src "$OUT/gen" -name '*.java')
"$BT/d8" --min-api 31 --lib "$JAR" --output "$OUT" $(find "$OUT/classes" -name '*.class')
(cd "$OUT" && zip -q base.apk classes.dex)
"$BT/zipalign" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:choreswidget --out ../widget/chores-widget.apk "$OUT/aligned.apk"
"$BT/apksigner" verify ../widget/chores-widget.apk
rm -rf "$OUT" ../widget/chores-widget.apk.idsig
# Phones with the widget compare themselves to this number and offer the update.
sed -n 's/.*versionCode="\([0-9]*\)".*/\1/p' AndroidManifest.xml > ../widget/latest.txt
echo "Built widget/chores-widget.apk"
