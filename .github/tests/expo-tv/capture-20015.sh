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
wait_for_picture() {
  for _ in {1..12}; do
    press UP
    if dump && node_for 'Duraklat' >/dev/null; then return; fi
  done
  printf 'The player never reported a displayed frame.
' >&2
  adb exec-out screencap -p >"$evidence/player-timeout.png"
  return 1
}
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
wait_for 'Ana Sayfa' focused
capture '01-Sol-Menu'
press RIGHT
wait_for 'Katalogda ara' focused
wait_for 'Orman Günlüğü'
capture '02-Ana-Sayfa'
press RIGHT
wait_for 'Kategoriler' focused
press CENTER
wait_for 'Tümü' focused
capture '03-Kategoriler'
press DOWN
wait_for 'Canlı TV' focused
adb shell input keyevent KEYCODE_BACK
wait_for 'Kategoriler' focused
echo 'Home, sidebar, and category dialog verified.'

tap 'Canlı TV'
wait_for 'TRT 1'
wait_for 'Kanal D'
wait_for 'Star TV'
capture '04-Canli-TV'
tap 'Ülkeler'
wait_for 'Tüm ülkeler' focused
press DOWN
wait_for 'Türkiye' focused
press DOWN
wait_for 'Almanya' focused
capture '05-Ulkeler'
press CENTER
wait_for 'ZDF'
absent 'TRT 1'
capture '05b-Almanya'
echo 'Live channel order, D-pad country selection, and German channel filtering verified.'

tap 'Filmler'
wait_for 'Sayfa 1 / 2'
wait_for 'Big Buck Bunny'
capture '06-Filmler'
tap 'Hesabım'
wait_for 'Yayın hattı'
capture '10-Hesabim'
echo 'Film grid, two pages, and account screen verified.'

tap 'Ana Sayfa'
tap 'Kategoriler'
tap 'Kategori ara'
adb shell input text 'Aile'
adb shell input keyevent KEYCODE_BACK
wait_for 'Aile'
absent 'Tümü'
tap 'Aile'
wait_for 'Orman ve Aile'
wait_for '1 içerik'
tap 'Ana Sayfa'
wait_for '2008 Filmler'
echo 'Category search and selection reduce the archive to the correct item.'

search_text 'Katalogda ara' 'Bunny' 'Ara'
wait_for '1 sonuç'
wait_for 'Big Buck Bunny'
absent 'Orman Günlüğü'
capture '07-Katalog-Arama'
tap 'Big Buck Bunny'
wait_for 'Oynatıcıyı kapat'
wait_for_picture
capture '09-Film-Oynatici'
adb shell input keyevent KEYCODE_BACK
wait_for 'Big Buck Bunny' focused
echo 'Global search, sample film playback, and restored poster focus verified.'

tap 'Canlı TV'
tap 'Ülkeler'
tap 'Almanya'
search_text 'Bu kategoride kanal ara' 'ZDF' 'Ara'
wait_for '1 sonuç'
absent 'Das Erste'
tap 'Bu kategoride kanal ara'
tap 'Temizle'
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
echo 'Scoped live search, pills, and addition/removal of persisted favorites verified.'

tap 'Filmler'
tap 'Sonraki'
wait_for 'Sayfa 2 / 2'
wait_for 'Orman ve Aile'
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
grep -F 'PUT /me/personal-library/favorites 200' "$evidence/fixture.log"
grep -F 'DELETE /me/personal-library/favorites 200' "$evidence/fixture.log"
grep -E 'GET /clip.mp4 (200|206)' "$evidence/fixture.log"
printf 'TV browsing, D-pad focus, filtering, search, pages, favorites, and film playback passed.\n'
