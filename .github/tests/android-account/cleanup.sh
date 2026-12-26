#!/usr/bin/env bash
set -eu
export PATH="$ANDROID_SDK_ROOT/platform-tools:$PATH"
pkg=vip.flixify.tv.expo.test20018
if timeout 10 adb get-state 2>/dev/null | grep -q device; then
  trap 'timeout 10 adb emu kill >/dev/null 2>&1 || true' EXIT
  adb shell am force-stop "$pkg" >/dev/null
  adb shell rm -f /sdcard/screen-check.xml
  adb uninstall "$pkg" >/dev/null || true
  adb logcat -c
  apps=$(adb shell pm list packages "$pkg")
  test -z "$apps"
  echo "Test application removed"
else
  echo "Device unavailable for uninstall"
  exit 1
fi
