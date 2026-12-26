#!/usr/bin/env bash
set -euo pipefail
root="$PWD"
sdk="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"
export PATH="$sdk/build-tools/36.0.0:$PATH"
platform="$sdk/platforms/android-36/android.jar"
mkdir -p "$RUNNER_TEMP/controller"
cd "$RUNNER_TEMP/controller"
cat > AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="vip.flixify.tv.qa.remote">
  <uses-sdk android:minSdkVersion="28" android:targetSdkVersion="36"/>
  <application android:label="Flixify TV QA"/>
  <instrumentation android:name=".ExoRemote" android:targetPackage="vip.flixify.tv.expo.preview"/>
</manifest>
XML
aapt2 link -o controller.apk -I "$platform" --manifest AndroidManifest.xml
javac --release 11 -classpath "$platform" -d . "$root/.github/tests/expo-tv/ExoRemote.java"
d8 --lib "$platform" --min-api 28 --output . vip/flixify/tv/qa/remote/ExoRemote*.class
zip -q controller.apk classes.dex
zipalign -f 4 controller.apk "$RUNNER_TEMP/remote.apk"
# Both isolated test packages use the disposable template's debug signature.
apksigner sign --ks "$root/clients/expo-tv/android/app/debug.keystore" --ks-key-alias androiddebugkey \
  --ks-pass pass:android "$RUNNER_TEMP/remote.apk"
