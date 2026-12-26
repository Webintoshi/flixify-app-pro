#!/usr/bin/env bash
# A new Google TV per job. No saved AVD or account backup.
set -eu
sudo chmod a+rw /dev/kvm
export PATH="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin:$ANDROID_SDK_ROOT/platform-tools:$PATH"
echo "$ANDROID_SDK_ROOT/platform-tools" >> "$GITHUB_PATH"
yes | sdkmanager --licenses >/dev/null
image='system-images;android-36;google-tv;x86_64'
sdkmanager --install platform-tools emulator "$image" --channel=0 >/dev/null ||
  sdkmanager --install platform-tools emulator "$image" --channel=0 >/dev/null
export ANDROID_USER_HOME="$HOME/.android"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd --force -n screen --package "$image" --device tv_1080p \
  -p "$ANDROID_AVD_HOME/screen.avd"
"$ANDROID_SDK_ROOT/emulator/emulator" -list-avds | grep -Fx screen
adb start-server
for attempt in 1 2; do
  nohup "$ANDROID_SDK_ROOT/emulator/emulator" -port 5554 -avd screen -memory 2048 -cores 2 -no-window -no-snapshot \
    -noaudio -no-boot-anim -gpu swiftshader >"$RUNNER_TEMP/boot.log" 2>&1 </dev/null &
  pid=$!
  if timeout 220 bash -c 'until adb shell getprop sys.boot_completed 2>/dev/null | grep -q 1; do sleep 3; done'; then
    sleep 5
    adb shell input keyevent KEYCODE_WAKEUP
    adb shell wm dismiss-keyguard
    adb shell settings put global stay_on_while_plugged_in 7
    adb shell settings put system screen_off_timeout 1800000
    adb install --abi x86_64 clients/expo-tv/android/app/build/outputs/apk/release/app-release.apk
    exit 0
  fi
  tail -n 16 "$RUNNER_TEMP/boot.log"
  kill "$pid" || true
  wait "$pid" || true
done
exit 1
