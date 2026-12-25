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

wait_for 'Kumandayla giriş yap' focused
if [ "${TV_CHECK_PAIRING_AND_FOCUS:-0}" = 1 ]; then
  wait_for 'TV’ye giriş için QR kodu'
  wait_for 'Eşleştirme kodu ABCD-EFGH'
  capture 'Giris-QR'
  "$RUNNER_TEMP/flixify-ui-python/bin/python" - "$evidence/Giris-QR.png" <<'PY'
from PIL import Image, ImageChops, ImageOps, ImageStat
import sys

screen = Image.open(sys.argv[1]).convert("RGB")
wall = Image.open("clients/expo-tv/assets/login/poster-wall.jpg").convert("RGB")
expected = ImageOps.fit(wall, screen.size)
width, height = screen.size
right = (int(width * 0.60), int(height * 0.15), int(width * 0.99), int(height * 0.87))
difference = ImageStat.Stat(ImageChops.difference(screen.crop(right), expected.crop(right))).mean
assert max(difference) < 24, f"The poster wall must fill the screen without an intrinsic-size crop: {difference}"
PY
fi
press CENTER
tap 'E-posta adresi'
adb shell input text 'tv-test@example.invalid'
adb shell input keyevent KEYCODE_BACK
tap 'Kod gönder'
tap '6 haneli kod'
adb shell input text '123456'
adb shell input keyevent KEYCODE_BACK
tap 'Giriş yap'
wait_for '2008 Filmler'
if [ "${TV_CHECK_PAIRING_AND_FOCUS:-0}" = 1 ]; then
  wait_for 'Ana Sayfa' focused
  adb shell input dpad keyevent KEYCODE_DPAD_DOWN KEYCODE_DPAD_DOWN
  wait_for 'Filmler' focused
  press CENTER
  wait_for 'Filmlerde ara' clickable
  printf 'QR rendered, remote sign-in completed, two directional presses and OK selected Movies.\n'
fi

if [ "${TV_CHECK_LOCALIZED_CATALOG:-0}" = 1 ]; then
  tap 'Favoriler'
  wait_for 'Big Buck Bunny' clickable
  wait_for 'Orman Günlüğü' clickable

  tap 'Filmler'
  wait_for '40 içerik'
  if node_for 'Waldhase [DE]' >/dev/null 2>&1; then
    printf 'The German movie copy is still visible.\n' >&2
    exit 1
  fi
  tap 'Filmlerde ara'
  wait_for 'Filmlerde ara'
  adb shell input text 'Waldhase'
  adb shell input keyevent KEYCODE_BACK
  tap 'Ara'
  wait_for 'Big Buck Bunny' clickable
  wait_for '1 sonuç'
  capture 'Film-Tekillestirme'
fi

tap 'Canlı TV'
before=$(start_count)
tap 'TRT 1'
wait_frame 'live' "$before" 9000
capture 'Canli-Oynatici'
before=$(recovery_count)
curl -fsS -X POST http://127.0.0.1:18788/freeze/live.ts -o /dev/null
wait_recovery "$before"
adb shell input keyevent KEYCODE_BACK
wait_for 'TRT 1' focused

tap 'Filmler'
for attempt in {1..3}; do
  before=$(start_count)
  tap 'Big Buck Bunny'
  wait_frame "movie-$attempt" "$before" 5500
  if [ "$attempt" -eq 1 ]; then
    capture 'Film-Oynatici'
    pause_video
    if node_for 'Sezonlar ve bölümler' >/dev/null 2>&1; then
      printf 'Movies should not show the episode menu.\n' >&2
      exit 1
    fi
    tap 'Tam ekran'
    sleep 0.4
    capture 'Film-Tam-Ekran'
    press CENTER
    wait_for 'Tam ekran' clickable
  fi
  adb shell input keyevent KEYCODE_BACK
  wait_for 'Big Buck Bunny'
done
median=$(sed -En 's/^movie-[123] .*frameMs=([0-9]+)$/\1/p' "$evidence/playback-timings.txt" | sort -n | sed -n '2p')
printf 'Median native movie start: %s ms\n' "$median" | tee -a "$evidence/playback-timings.txt"

tap 'Diziler'
if [ "${TV_CHECK_LOCALIZED_CATALOG:-0}" = 1 ]; then
  wait_for '6 içerik'
  if node_for 'Waldtagebuch [DE]' >/dev/null 2>&1; then
    printf 'The German series copy is still visible.\n' >&2
    exit 1
  fi
fi
tap 'Orman Günlüğü'
before=$(start_count)
wait_for '1. Sezon · İlk Bölüm' focused
capture 'Dizi-Liste'
press CENTER
wait_frame 'episode-1' "$before" 5500
capture 'Dizi-Oynatici'
pause_video
initial_position=$(timeline_seconds)
tap '10 saniye ileri sar'
wait_position "$(( initial_position + 10 ))"
capture 'Dizi-Oynatici'
tap '10 saniye geri sar'
wait_position "$initial_position"
tap 'Ses seviyesi'
tap 'Sesi azalt'
wait_for '%90'
adb shell input keyevent KEYCODE_BACK

tap 'Ses parçaları'
tap_track 'Alternatif|Türkçe|Turkish|Track 2|Parça 2'
wait_track_selected audio
tap 'Altyazılar'
tap_track 'Deneme|Almanca|Deutsch|German|Track 1|Parça 1'
wait_track_selected subtitles
tap 'Oynatıcı ayarları'
wait_for 'Oynatma hızı'
tap '1,25×'
wait_for 'Ekranı doldur'
adb shell input keyevent KEYCODE_BACK
tap 'Sezonlar ve bölümler'
wait_for '1. Sezon · İkinci Bölüm' clickable
capture 'Dizi-Bolumler'
before=$(start_count)
tap '1. Sezon · İkinci Bölüm'
wait_frame 'episode-2' "$before" 5500
pause_video
before=$(start_count)
tap 'Sonraki bölüm'
wait_frame 'episode-next-season' "$before" 5500
pause_video
wait_for '2. Sezon · Yeni Sezon'
adb shell input keyevent KEYCODE_BACK
wait_for '2. Sezon · Yeni Sezon' focused
if [ "${TV_CHECK_LOCALIZED_CATALOG:-0}" = 1 ]; then
  grep -F 'Opened Turkish series variant' "$evidence/fixture.log"
  echo 'Localized catalogs, translated-name search, preserved favorites, and Turkish series playback passed.'
fi

if [ "${TV_CHECK_CHANNEL_FOCUS:-0}" = 1 ]; then
  adb shell input keyevent KEYCODE_BACK
  tap 'Hesabım'
  wait_for 'İzleme paketi'
  for attempt in {1..90}; do
    adb logcat -d -s ReactNativeJS:I | grep 'TV catalog benchmark' >"$evidence/catalog.log" || true
    if grep -q 'TV catalog benchmark complete' "$evidence/catalog.log"; then break; fi
    sleep 1
  done
  cat "$evidence/catalog.log"

  # The server only supplies the first 2.5 seconds of this request. Keep the
  # original three film start measurements separate from this fault injection.
  tap 'Filmler'
  before=$(start_count)
  curl -fsS -X POST http://127.0.0.1:18788/freeze/next-movie -o /dev/null
  tap 'Big Buck Bunny'
  wait_frame 'movie-stall' "$before" 5500
  for attempt in {1..50}; do
    adb logcat -d -s FlixifyVlc:I >"$evidence/vod.log"
    if grep -q 'fixture resumed' "$evidence/vod.log"; then break; fi
    sleep 0.5
  done
  python3 - "$evidence" <<'PY' | tee -a "$evidence/playback-timings.txt"
from pathlib import Path
import re
import sys

folder = Path(sys.argv[1])
http = (folder / "fixture.log").read_text().split("Fixture froze movie after ")
assert len(http) == 2 and "Movie opened at" in http[1], "No new connection after movie stall"
log = (folder / "vod.log").read_text()
assert log.count("retry engine=media3 reason=stall live=false") == 1
last, target = map(int, re.search(r"fixture hold ptsMs=(\d+) targetMs=(\d+)", log).groups())
first, elapsed = map(int, re.search(r"fixture resumed ptsMs=(\d+) elapsedMs=(\d+)", log).groups())
print(f"Movie recovery last={last} target={target} first={first} elapsed={elapsed} ms")
assert last >= 1000 and abs(first - last) <= 500 and abs(first - target) <= 500
assert 4500 <= elapsed < 8000, "An empty, stalled movie buffer should resume before the decoder timeout"
PY
  adb shell input keyevent KEYCODE_BACK
  wait_for 'Big Buck Bunny'

  tap 'Canlı TV'
  before=$(start_count)
  tap 'TRT 1'
  wait_frame 'channel-start' "$before" 9000
  wait_for 'Duraklat' clickable
  press RIGHT
  # Android can consume the first direction when leaving touch mode.
  for attempt in {1..3}; do
    dump || continue
    if node_for 'Sonraki kanal' focused >/dev/null; then break; fi
    if node_for 'Duraklat' focused >/dev/null; then press RIGHT; break; fi
  done
  wait_for 'Sonraki kanal' focused
  before=$(start_count)
  press CENTER
  wait_frame 'channel-next' "$before" 9000
  wait_for 'Sonraki kanal' focused
  node_for 'Kanal D' >/dev/null
  press LEFT
  wait_for 'Önceki kanal' focused
  before=$(start_count)
  press CENTER
  wait_frame 'channel-previous' "$before" 9000
  wait_for 'Sonraki kanal' focused
  wait_for 'TRT 1'
  grep 'Selected fixture channel' "$evidence/fixture.log" | tail -3 | awk '{print $NF}' >"$evidence/channels.txt"
  diff <(printf '%s\n' 2.ts 101.ts 2.ts) "$evidence/channels.txt"
  [[ $(adb logcat -d -s FlixifyVlc:I | grep -c 'Switching channel on existing Media3 player') -eq 2 ]]
  adb shell input keyevent KEYCODE_BACK
  wait_for 'TRT 1' focused
  echo 'D-pad next, previous and Back returned to TRT 1 with focus.'

  grep -q 'TV catalog benchmark complete' "$evidence/catalog.log"
fi

[[ -n "$median" && "$median" -lt 5500 ]]
if [ "$recovery_ok" != 1 ]; then
  echo 'Live recovery did not meet the 5000 ms target. See playback-timings.txt.' >&2
  exit 1
fi
printf 'Film, episodes, native audio and subtitle tracks, volume, player settings, fullscreen and live recovery passed.\n'
