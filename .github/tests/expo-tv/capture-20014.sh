#!/usr/bin/env bash
set -euo pipefail

repo=$PWD
evidence=$repo/evidence
mkdir -p "$evidence"
(cd "$RUNNER_TEMP/flixify-ui-media" && exec "$RUNNER_TEMP/flixify-ui-python/bin/python" "$repo/.github/tests/expo-tv/ui-fixture.py") >"$evidence/fixture.log" 2>&1 &
server=$!
trap 'adb logcat -d -s AndroidRuntime:E ReactNativeJS:E FlixifyVlc:E >"$evidence/android.log"; kill "$server" 2>/dev/null || true' EXIT
curl -fsS --retry 5 --retry-connrefused -I http://127.0.0.1:18788/clip.mp4 >/dev/null

apk=clients/expo-tv/android/app/build/outputs/apk/release/app-release.apk
package=vip.flixify.tv.expo.fixture20011
adb install --abi x86_64 "$apk"
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p "$package" | grep -F 'Status: ok'

dump() {
  timeout 13 adb shell uiautomator dump /sdcard/flixify-fixture.xml >/dev/null 2>&1 &&
    adb shell cat /sdcard/flixify-fixture.xml >"$RUNNER_TEMP/flixify-fixture.xml"
}

node_for() {
  python3 - "$RUNNER_TEMP/flixify-fixture.xml" "$1" "${2:-visible}" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET

tree, label, mode = sys.argv[1:]
for node in ET.parse(tree).iter("node"):
    if mode == "focused" and node.get("focused") != "true":
        continue
    if mode == "clickable" and node.get("clickable") != "true":
        continue
    children = node.iter("node") if mode != "visible" else [node]
    if any(label in (child.get("text"), child.get("content-desc")) for child in children):
        x0, y0, x1, y1 = map(int, re.findall(r"\d+", node.get("bounds", "")))
        if x1 > x0 and y1 > y0:
            print((x0 + x1) // 2, (y0 + y1) // 2)
            sys.exit(0)
sys.exit(1)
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

wait_for 'Telefon kameranla okut ve bu TV’yi onayla.'
capture '01-QR'
wait_for 'Kumandayla giriş yap' focused
press CENTER
wait_for 'E-posta adresi'
capture '02-Eposta'
tap 'E-posta adresi'
adb shell input text 'tv-test@example.invalid'
adb shell input keyevent KEYCODE_BACK
tap 'Kod gönder'
tap '6 haneli kod'
adb shell input text '123456'
adb shell input keyevent KEYCODE_BACK
tap 'Giriş yap'
wait_for 'Big Buck Bunny'
wait_for 'TRT 1'
capture '03-Ana-Sayfa'
tap 'Canlı TV'
wait_for 'TRT 1'
capture '06-Canli-TV'
tap 'Diziler'
tap 'Orman Günlüğü'
wait_for '1. Sezon · İlk Bölüm'
capture '08-Dizi-Ayrinti'
adb shell input keyevent KEYCODE_BACK
tap 'Ara'
tap 'Film, kanal veya dizi ara'
adb shell input text 'Bunny'
adb shell input keyevent KEYCODE_BACK
wait_for '1 sonuç'
capture '09-Arama'
tap 'Hesabım'
wait_for 'Test paketi'
capture '10-Hesabim'
tap 'Ana Sayfa'
wait_for 'Big Buck Bunny'
tap 'Ayrıntılar'
wait_for 'Ormanda yaşayan bir tavşanın kısa animasyon filmi.'
capture '04-Film-Ayrinti'
press CENTER
wait_for 'Oynatıcıyı kapat'
wait_for_picture
capture '05-Film-Oynatici'
sleep 6
capture '05b-Film-Tam-Ekran'
press CENTER
wait_for 'Duraklat'
capture '05c-Film-Kumandayla-Acilan-Kontroller'
echo 'Remote OK revealed the hidden player controls.'
press CENTER
wait_for 'Oynat'
press CENTER
wait_for 'Duraklat'
echo 'Remote OK paused and resumed the player.'
adb shell input keyevent KEYCODE_BACK
wait_for 'Ormanda yaşayan bir tavşanın kısa animasyon filmi.'
wait_for 'İzle' focused
adb shell input keyevent KEYCODE_BACK
wait_for 'Ayrıntılar' focused
tap 'Canlı TV'
wait_for 'TRT 1'
capture '06-Canli-TV'
tap 'TRT 1'
wait_for 'Sonraki kanal'
wait_for_picture
tap 'Sonraki kanal'
wait_for 'ATV'
wait_for_picture
capture '07-Canli-Oynatici'
adb shell input keyevent KEYCODE_BACK
wait_for 'ATV' focused
tap 'Diziler'
tap 'Orman Günlüğü'
wait_for '1. Sezon · İlk Bölüm'
capture '08-Dizi-Ayrinti'
press CENTER
wait_for 'Oynatıcıyı kapat'
wait_for_picture
adb shell input keyevent KEYCODE_BACK
wait_for '1. Sezon · İlk Bölüm' focused
adb shell input keyevent KEYCODE_BACK
tap 'Ara'
tap 'Film, kanal veya dizi ara'
adb shell input text 'Bunny'
adb shell input keyevent KEYCODE_BACK
wait_for '1 sonuç'
capture '09-Arama'
tap 'Hesabım'
wait_for 'Test paketi'
capture '10-Hesabim'
tap 'Test bilgisi'
capture '11-Ilk-Kare-Olcumleri'
adb shell input keyevent KEYCODE_BACK
tap 'Çıkış yap'
tap 'Çıkış yap'
wait_for 'Kumandayla giriş yap'
grep -F 'POST /auth/email/verify 200' "$evidence/fixture.log"
grep -E 'GET /clip.mp4 (200|206)' "$evidence/fixture.log"
grep -F 'GET /live.ts 200' "$evidence/fixture.log"
printf 'Fixture email, playback, channel switch, search, account, and logout completed.\n'
