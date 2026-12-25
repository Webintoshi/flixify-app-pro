#!/usr/bin/env bash
set -euo pipefail
source .github/tests/expo-tv/setup-tv-fixture.sh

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
