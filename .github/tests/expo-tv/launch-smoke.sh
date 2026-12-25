#!/usr/bin/env bash
set -euo pipefail

apk=$1
sha=$2
package=$3
abi=$4
build=$5
check_controls=${6:-false}
xml=/sdcard/flixify-launch.xml

printf '%s  %s\n' "$sha" "$apk" | sha256sum -c
adb install --abi "$abi" "$apk"
adb shell dumpsys package "$package" | grep -F "primaryCpuAbi=$abi"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard

wait_for_text() {
  timeout 55 bash -c '
    until adb shell uiautomator dump "$1" >/dev/null 2>&1 &&
      adb shell cat "$1" | grep -F "$2" >/dev/null; do
      sleep 1
    done
  ' _ "$xml" "$1"
}

remote_login_focused() {
  timeout 8 adb shell uiautomator dump "$xml" >/dev/null 2>&1 || return 1
  adb shell cat "$xml" | python3 -c '
import sys
import xml.etree.ElementTree as ET

label = "Kumandayla giriş yap"
root = ET.parse(sys.stdin)
for node in root.iter("node"):
    if node.get("focused") != "true":
        continue
    if any(label in (child.get("text"), child.get("content-desc")) for child in node.iter("node")):
        sys.exit(0)
sys.exit(1)
'
}

focus_remote_login() {
  if remote_login_focused; then return; fi
  for direction in DOWN DOWN UP UP LEFT RIGHT DOWN; do
    adb shell input dpad keyevent "KEYCODE_DPAD_$direction"
    if remote_login_focused; then return; fi
  done
  printf 'TV_QA_REMOTE_LOGIN_FOCUS_MISSING abi=%s\n' "$abi" >&2
  return 1
}

for category in LAUNCHER LEANBACK_LAUNCHER; do
  intent="android.intent.category.$category"
  adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c "$intent" -p "$package" | grep -F MainActivity
  adb shell am force-stop "$package"
  adb shell rm -f "$xml"
  start=$(date +%s%3N)
  adb shell am start -W -a android.intent.action.MAIN -c "$intent" -p "$package" | grep -F 'Status: ok'
  wait_for_text 'Kumandayla giriş yap'
  elapsed=$(($(date +%s%3N) - start))
  adb shell pidof "$package" >/dev/null
  printf 'TV_QA_LOGIN_VISIBLE build=%s abi=%s launcher=%s elapsed_ms=%s sha256=%s\n' "$build" "$abi" "$category" "$elapsed" "$sha"
done

if [ "$check_controls" = true ]; then
  wait_for_text 'Telefon kameranla okut'
  printf 'TV_QA_QR_VISIBLE abi=%s\n' "$abi"
  focus_remote_login
  printf 'TV_QA_REMOTE_LOGIN_FOCUSED abi=%s\n' "$abi"
  adb shell input dpad keyevent KEYCODE_DPAD_CENTER
  wait_for_text 'QR ile giriş yap'
  wait_for_text 'E-posta adresi'
  printf 'TV_QA_REMOTE_LOGIN_VISIBLE abi=%s\n' "$abi"
  adb shell input dpad keyevent KEYCODE_BACK
  wait_for_text 'Kumandayla giriş yap'
  printf 'TV_QA_QR_REMOTE_AND_BACK_OK abi=%s\n' "$abi"
fi
adb shell rm -f "$xml"
