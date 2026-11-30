#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
tools=$(find "$ANDROID_HOME/build-tools" -maxdepth 1 -mindepth 1 -type d | sort -V | tail -1)
android_jar=$(find "$ANDROID_HOME/platforms" -name android.jar | sort -V | tail -1)
runner=$(cd "$(dirname "$0")" && pwd)
cd "$work"
# The delivery APK contains the native engine. Only Java declarations are used here to compile the instrumentation.
curl --retry 3 -fsSL https://repo.maven.apache.org/maven2/org/videolan/android/libvlc-all/3.7.5/libvlc-all-3.7.5.aar -o sdk.aar
unzip -p sdk.aar classes.jar >vlc.jar
mkdir classes dex
javac -source 8 -target 8 -cp "$android_jar:vlc.jar" -d classes "$runner/HttpPlayback.java"
jar cf probe.jar -C classes .
"$tools/d8" --min-api 24 --lib "$android_jar" --classpath vlc.jar --output dex probe.jar
cat >AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="vip.flixify.qa"><uses-sdk android:minSdkVersion="24" android:targetSdkVersion="30"/><application android:testOnly="true"/><instrumentation android:name="vip.flixify.qa.HttpPlayback" android:targetPackage="vip.flixify.tv.expo.preview"/></manifest>
XML
"$tools/aapt2" link -I "$android_jar" --manifest AndroidManifest.xml -o probe.apk
(cd dex && zip -q ../probe.apk classes.dex)
"$tools/zipalign" -f 4 probe.apk aligned.apk
# Match the release template's preview certificate, without using a production key.
npm pack expo-template-bare-minimum@56.0.38 --silent >/dev/null
tar -xOf expo-template-bare-minimum-56.0.38.tgz package/android/app/debug.keystore > preview.keystore
"$tools/apksigner" sign --ks preview.keystore --ks-pass pass:android --out test.apk aligned.apk
adb install -t test.apk
if ! command -v ffmpeg >/dev/null; then sudo apt-get -qq update && sudo apt-get -qq install -y ffmpeg; fi
mkdir fixture
ffmpeg -v error -f lavfi -i 'testsrc2=size=320x180:rate=12' -t 50 -c:v libx264 -movflags +faststart fixture/clip.mp4
python3 -m http.server 18788 --bind 127.0.0.1 --directory fixture >http.log 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
adb reverse tcp:18788 tcp:18788
timeout 100 adb shell am instrument -w vip.flixify.qa/.HttpPlayback | tee result.txt
grep -F 'HTTP_FRAME_PAUSE_RESUME_OK' result.txt
grep -F 'GET /clip.mp4' http.log
