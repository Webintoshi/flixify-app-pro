#!/usr/bin/env bash
set -euo pipefail

repo=$PWD
evidence=$repo/evidence
mkdir -p "$evidence"
(cd "$RUNNER_TEMP/flixify-ui-media" && exec "$RUNNER_TEMP/flixify-ui-python/bin/python" "$repo/.github/tests/expo-tv/fixture-20016.py") >"$evidence/fixture.log" 2>&1 &
server=$!
cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    adb exec-out screencap -p >"$evidence/failure.png" || true
    cp "$RUNNER_TEMP/flixify-fixture.xml" "$evidence/failure.xml" || true
  fi
  adb logcat -d -s AndroidRuntime:E ReactNativeJS:I FlixifyVlc:I >"$evidence/android.log" || true
  kill "$server" 2>/dev/null || true
}
trap cleanup EXIT
curl -fsS --retry 5 --retry-connrefused -I http://127.0.0.1:18788/clip.mp4 >/dev/null

apk=clients/expo-tv/android/app/build/outputs/apk/release/app-release.apk
package=vip.flixify.tv.expo.fixture20011
adb install --abi x86_64 "$apk"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p "$package" | grep -F 'Status: ok'

dump() {
  timeout 8 adb shell uiautomator dump /sdcard/flixify-fixture.xml >/dev/null 2>&1 &&
    adb shell cat /sdcard/flixify-fixture.xml >"$RUNNER_TEMP/flixify-fixture.xml"
}

node_for() {
  python3 - "$RUNNER_TEMP/flixify-fixture.xml" "$1" "${2:-visible}" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

tree, label, mode = sys.argv[1:]
nodes = list(ET.parse(tree).iter("node"))
matches = []
for node in nodes:
    if mode == "focused" and node.get("focused") != "true":
        continue
    if mode == "clickable" and node.get("clickable") != "true":
        continue
    if node.get("content-desc") == label:
        priority = 0
    elif node.get("text") == label:
        priority = 1
    elif mode != "visible" and any(label in (child.get("text"), child.get("content-desc")) for child in node.iter("node")):
        priority = 2
    else:
        continue
    x0, y0, x1, y1 = map(int, re.findall(r"\d+", node.get("bounds", "")))
    if x1 > x0 and y1 > y0:
        matches.append((priority, (x1 - x0) * (y1 - y0), (x0 + x1) // 2, (y0 + y1) // 2))
if not matches:
    sys.exit(1)
_, _, x, y = min(matches)
print(x, y)
PY
}

wait_for() {
  for _ in {1..9}; do
    if dump && node_for "$1" "${2:-visible}" >/dev/null; then return; fi
  done
  printf 'Expected UI element missing: %s (%s)\n' "$1" "${2:-visible}" >&2
  return 1
}

tap() {
  wait_for "$1" clickable
  local x y
  read -r x y <<<"$(node_for "$1" clickable)"
  adb shell input touchscreen tap "$x" "$y"
}

press() { adb shell input dpad keyevent "KEYCODE_DPAD_$1"; }
capture() { adb exec-out screencap -p >"$evidence/$1.png"; }

start_count() {
  (adb logcat -d -s FlixifyVlc:I | grep -c 'startup decoder=') || true
}

recovery_count() {
  adb logcat -d -s FlixifyVlc:I | awk '/live-recovered elapsedMs=[0-9]+/ { n++ } END { print n+0 }'
}

# A reconnect may retain the existing player. Its startup time does not
# include the wait since the last frame before the interruption.
recovery_ok=0
wait_recovery() {
  local previous=$1 log elapsed poll
  for ((poll=0; poll<70; poll++)); do
    log=$(adb logcat -d -s FlixifyVlc:I | awk -v first="$((previous + 1))" \
      '/live-recovered elapsedMs=[0-9]+/ && ++n == first { print }')
    if [[ "$log" =~ live-recovered\ elapsedMs=([0-9]+) ]]; then
      elapsed=${BASH_REMATCH[1]}
      printf '%s\n' "$log" | tee -a "$evidence/playback-timings.txt"
      if ! grep -E 'Fixture froze /live[.]ts at GET count 1$' "$evidence/fixture.log" ||
         ! grep -E 'Live stream opened, request 2$' "$evidence/fixture.log"; then
        echo 'Expected the frozen first request and a second live request.' | tee -a "$evidence/playback-timings.txt" >&2
      elif ((elapsed <= 0 || elapsed > 5000)); then
        printf 'Live recovery outside (0, 5000] ms: %s ms.\n' "$elapsed" | tee -a "$evidence/playback-timings.txt" >&2
      else
        recovery_ok=1
      fi
      return
    fi
    sleep 0.5
  done
  echo 'No live recovery event after freeze.' | tee -a "$evidence/playback-timings.txt" >&2
}

wait_frame() {
  local name=$1 previous=$2 max=$3 log elapsed
  local polls=65
  for (( poll=0; poll<polls; poll++ )); do
    if [ "$(start_count)" -gt "$previous" ]; then
      log=$(adb logcat -d -s FlixifyVlc:I | grep 'startup decoder=' | tail -1)
      elapsed=$(sed -E 's/.*frameMs=([0-9]+).*/\1/' <<< "$log")
      printf '%s %s\n' "$name" "$log" | tee -a "$evidence/playback-timings.txt"
      if [ "$elapsed" -ge "$max" ]; then
        printf '%s exceeded the comparison limit of %s ms.\n' "$name" "$max" | tee -a "$evidence/playback-timings.txt"
      fi
      return
    fi
    sleep 0.5
  done
  printf 'No displayed video frame for %s\n' "$name" >&2
  return 1
}

pause_video() {
  # The active timeline emits accessibility updates. Touch its play button before asking
  # UI Automator to wait for an idle accessibility tree on the 1080p test profile.
  adb shell input touchscreen tap 102 1010
  wait_for 'Oynat' clickable
}

timeline_seconds() {
  python3 - "$RUNNER_TEMP/flixify-fixture.xml" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

for node in ET.parse(sys.argv[1]).iter("node"):
    label = node.get("content-desc", "")
    if not label.startswith("Oynatma konumu"):
        continue
    match = re.search(r"(\d+):(\d{2})\s*/", label)
    if match:
        minutes, seconds = map(int, match.groups())
        print(minutes * 60 + seconds)
        sys.exit()
sys.exit(1)
PY
}

wait_position() {
  local expected=$1 position
  for _ in {1..5}; do
    if dump && position=$(timeline_seconds) && [ "$position" = "$expected" ]; then return; fi
  done
  printf 'Player position did not reach %s seconds.\n' "$expected" >&2
  return 1
}

tap_track() {
  local pattern=$1 attempt xy
  for attempt in {1..4}; do
    dump || continue
    xy=$(python3 - "$RUNNER_TEMP/flixify-fixture.xml" "$pattern" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET
path, pattern = sys.argv[1:]
for node in ET.parse(path).iter("node"):
    if node.get("clickable") != "true":
        continue
    title = node.get("content-desc") or node.get("text") or ""
    if re.search(pattern, title, re.IGNORECASE):
        a, b, c, d = map(int, re.findall(r"\d+", node.get("bounds")))
        if a < c and b < d:
            print((a + c) // 2, (b + d) // 2)
            break
PY
)
    if [ -n "$xy" ]; then
      local x y
      read -r x y <<< "$xy"
      adb shell input touchscreen tap "$x" "$y"
      return
    fi
  done
  printf 'Track missing: %s\n' "$pattern" >&2
  return 1
}

wait_track_selected() {
  local type=$1
  for _ in {1..8}; do
    if adb logcat -d -s FlixifyVlc:I | grep -E "track type=$type id=[0-9]+"; then return; fi
    sleep 0.25
  done
  return 1
}
