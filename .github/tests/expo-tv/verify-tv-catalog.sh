#!/usr/bin/env bash
set -euo pipefail

repo=$PWD
evidence=$repo/evidence
mkdir -p "$evidence"
(cd "$RUNNER_TEMP/flixify-ui-media" && exec "$RUNNER_TEMP/flixify-ui-python/bin/python" "$repo/.github/tests/expo-tv/fixture-20015.py") >"$evidence/fixture.log" 2>&1 &
server=$!
cleanup() {
  local status=$?
  if [ "$status" -ne 0 ]; then
    adb exec-out screencap -p >"$evidence/failure.png" || true
    cp "$RUNNER_TEMP/flixify-fixture.xml" "$evidence/failure.xml" || true
  fi
  adb logcat -d -s AndroidRuntime:E ReactNativeJS:E FlixifyVlc:E >"$evidence/android.log" || true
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

absent() {
  dump && ! node_for "$1" >/dev/null
}

search_text() {
  tap "$1"
  wait_for "$1"
  adb shell input text "$2"
  adb shell input keyevent KEYCODE_BACK
  tap "$3"
}

wait_for 'Kumandayla giriş yap' focused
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

tap 'Canlı TV'
wait_for 'TRT 1'
tap 'Ülkeler'
tap 'Almanya'
wait_for 'ZDF'
search_text 'Bu kategoride kanal ara' 'ZDF' 'Ara'
wait_for '1 sonuç'
absent 'Das Erste'
tap 'Bu kategoride kanal ara'
wait_for 'Bu kategoride kanal ara'
adb shell input keyevent KEYCODE_BACK
tap 'Temizle'
wait_for 'Das Erste'
tap 'Ülkeler'
tap 'Tüm ülkeler'
tap 'Haber'
wait_for 'TRT Haber'
absent 'TRT 1'
tap 'Ulusal'
tap 'TRT 1 favorilere ekle'
wait_for 'TRT 1 favorilerden çıkar'
tap 'Favoriler'
wait_for 'TRT 1'
capture '08-Favoriler'
tap 'TRT 1 favorilerden çıkar'
wait_for 'Favori listen henüz boş.'
grep -F 'PUT /me/personal-library/favorites 200' "$evidence/fixture.log"
grep -F 'DELETE /me/personal-library/favorites 200' "$evidence/fixture.log"
echo 'Scoped live search, pills, and addition/removal of persisted favorites verified.'

tap 'Filmler'
wait_for 'Sayfa 1 / 2'
tap 'Sonraki'
wait_for 'Sayfa 2 / 2'
wait_for 'Orman ve Aile'
capture '06b-Filmler-Sayfa-2'
search_text 'Sayfaya git' '1' 'Git'
wait_for 'Sayfa 1 / 2'
wait_for 'Big Buck Bunny'
search_text 'Filmlerde ara' 'Sincap' 'Ara'
wait_for 'Sincapların Planı'
wait_for '1 sonuç'
absent 'Big Buck Bunny'
tap 'Diziler'
tap 'Orman Günlüğü'
wait_for '1. Sezon · İlk Bölüm'
adb shell input keyevent KEYCODE_BACK
wait_for 'Orman Günlüğü' focused
echo 'Next page, direct page selection, film search, and series focus restoration verified.'

tap 'Ara'
wait_for 'Katalogda ara'
adb shell input text 'Bunny'
adb shell input keyevent KEYCODE_BACK
tap 'Ara'
wait_for '1 sonuç'
tap 'Big Buck Bunny'

# UIAutomator requires an idle screen. Look for the decoded video pixels while VLC is playing.
verify_picture() {
  for _ in {1..16}; do
    adb exec-out screencap -p > "$evidence/09-Film-Tam-Ekran.png"
    if "$RUNNER_TEMP/flixify-ui-python/bin/python" - "$evidence/09-Film-Tam-Ekran.png" <<'PY'
from PIL import Image
import sys

image = Image.open(sys.argv[1]).convert('RGB')
width, height = image.size
frame = image.crop((width // 8, height // 4, width * 7 // 8, height * 3 // 4)).resize((80, 40))
bright = sum(max(pixel) >= 32 for pixel in frame.getdata())
sys.exit(0 if bright > 0.6 * 80 * 40 else 1)
PY
    then
      return
    fi
    sleep 2
  done
  printf 'The player never rendered sample video pixels.\n' >&2
  return 1
}
verify_picture
press UP
sleep 0.4
capture '09-Film-Oynatici'
adb shell input keyevent KEYCODE_BACK
wait_for 'Big Buck Bunny' focused
grep -E 'GET /clip.mp4 (200|206)' "$evidence/fixture.log"
tap 'Hesabım'
tap 'Test bilgisi'
capture '11-Ilk-Kare-Olcumleri'
if dump; then
  grep -oE 'Filmde ilk kare · [0-9]+ ms' "$RUNNER_TEMP/flixify-fixture.xml" || true
fi
printf 'Global search, first video frame, player return, favorite writes, and film pages verified.\n'
