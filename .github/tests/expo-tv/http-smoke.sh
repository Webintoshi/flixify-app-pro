#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
tools=$(find "$ANDROID_HOME/build-tools" -maxdepth 1 -mindepth 1 -type d | sort -V | tail -1)
android_jar=$(find "$ANDROID_HOME/platforms" -name android.jar | sort -V | tail -1)
runner=$(cd "$(dirname "$0")" && pwd)
repo=$(git rev-parse --show-toplevel)
app_package=$(node -p "require('$repo/clients/expo-tv/app.json').expo.android.package")
playback_class=$(find "$repo/clients/expo-tv/modules/flixify-vlc/android/build" -name VlcPlayback.class -type f -print -quit)
test -f "$playback_class"
playback_classes=${playback_class%/vip/flixify/player/VlcPlayback.class}
cd "$work"
# The delivery APK contains the native engine. Only Java declarations are used here to compile the instrumentation.
curl --retry 3 -fsSL https://repo.maven.apache.org/maven2/org/videolan/android/libvlc-all/3.7.5/libvlc-all-3.7.5.aar -o sdk.aar
unzip -p sdk.aar classes.jar >vlc.jar
mkdir classes dex
javac -source 8 -target 8 -cp "$android_jar:vlc.jar:$playback_classes" -d classes "$runner/HttpPlayback.java"
jar cf probe.jar -C classes .
jar cf playback.jar -C "$playback_classes" .
"$tools/d8" --min-api 24 --lib "$android_jar" --classpath vlc.jar --classpath playback.jar --output dex probe.jar
cat >AndroidManifest.xml <<XML
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="vip.flixify.qa"><uses-sdk android:minSdkVersion="24" android:targetSdkVersion="30"/><application android:testOnly="true"/><instrumentation android:name="vip.flixify.qa.HttpPlayback" android:targetPackage="$app_package"/></manifest>
XML
"$tools/aapt2" link -I "$android_jar" --manifest AndroidManifest.xml -o probe.apk
(cd dex && zip -q ../probe.apk classes.dex)
"$tools/zipalign" -f 4 probe.apk aligned.apk
if [ -n "${TV_TEST_KEYSTORE:-}" ]; then
  "$tools/apksigner" sign --ks "$TV_TEST_KEYSTORE" --ks-pass env:TV_TEST_STORE_PASSWORD --out test.apk aligned.apk
else
  npm pack expo-template-bare-minimum@56.0.38 --silent >/dev/null
  tar -xOf expo-template-bare-minimum-56.0.38.tgz package/android/app/debug.keystore > preview.keystore
  "$tools/apksigner" sign --ks preview.keystore --ks-pass pass:android --out test.apk aligned.apk
fi
adb install -t test.apk
if ! command -v ffmpeg >/dev/null; then sudo apt-get -qq update && sudo apt-get -qq install -y ffmpeg; fi
mkdir fixture
ffmpeg -v error -f lavfi -i 'testsrc2=size=320x180:rate=12' -t 35 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -movflags +faststart fixture/clip.mp4
ffmpeg -v error -f lavfi -i 'testsrc2=size=320x180:rate=12' -t 35 -c:v libx264 -profile:v baseline -pix_fmt yuv420p fixture/episode.mkv
ffmpeg -v error -f lavfi -i 'testsrc2=size=320x180:rate=12' -t 45 -c:v libx264 -preset ultrafast -g 12 -f mpegts fixture/live.ts
cp fixture/live.ts fixture/channel.ts
cp fixture/live.ts fixture/paused-live.ts
cp fixture/live.ts fixture/delayed-live.ts
python3 "$runner/http-fixture.py" >http.log 2>&1 &
server=$!
report_fixture() {
  cat http.log
  kill "$server" 2>/dev/null || true
}
trap report_fixture EXIT
curl --fail --silent --show-error --retry 5 --retry-connrefused --max-time 10 -I http://127.0.0.1:18788/clip.mp4
timeout 85 adb shell am instrument -w -e scenario live vip.flixify.qa/.HttpPlayback | tee live-result.txt
timeout 65 adb shell am instrument -w -e scenario delayed-live vip.flixify.qa/.HttpPlayback | tee delayed-live-result.txt
timeout 65 adb shell am instrument -w -e scenario movie vip.flixify.qa/.HttpPlayback | tee movie-result.txt
timeout 65 adb shell am instrument -w -e scenario episode vip.flixify.qa/.HttpPlayback | tee episode-result.txt
timeout 65 adb shell am instrument -w -e scenario paused-live vip.flixify.qa/.HttpPlayback | tee paused-live-result.txt
grep -F 'HTTP_LIVE_RECOVERY_OK' live-result.txt
grep -F 'HTTP_DELAYED_LIVE_FIRST_FRAME_OK' delayed-live-result.txt
grep -F 'HTTP_MOVIE_FRAME_PAUSE_RESUME_OK' movie-result.txt
grep -F 'HTTP_EPISODE_FRAME_PAUSE_RESUME_OK' episode-result.txt
grep -F 'HTTP_PAUSED_LIVE_STAYS_STOPPED' paused-live-result.txt
grep -F 'GET /clip.mp4' http.log
grep -F 'GET /episode.mkv' http.log
grep -F 'GET /channel.ts' http.log
live_before_freeze=$(awk '/Fixture froze \/live\.ts at GET count / {print $NF}' http.log)
paused_before_freeze=$(awk '/Fixture froze \/paused-live\.ts at GET count / {print $NF}' http.log)
test "$(grep -cF 'GET /live.ts' http.log)" -gt "$live_before_freeze"
test "$(grep -cF 'GET /paused-live.ts' http.log)" -eq "$paused_before_freeze"
test "$(grep -cF 'Delayed live connection accepted' http.log)" -eq 1
