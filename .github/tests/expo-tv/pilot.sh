#!/usr/bin/env bash
# Real Google TV navigation against the same isolated media fixture as the
# recovery benchmark. Touch is used for fixture entry and secondary panels.
set -euo pipefail
source .github/tests/expo-tv/setup-tv-fixture.sh

summary="$evidence/pilot.log"
xml="$RUNNER_TEMP/flixify-fixture.xml"
mkdir -p "$evidence/diagnostics"
record() { printf '%s\n' "$*" | tee -a "$summary"; }
back() { adb shell input keyevent KEYCODE_BACK; sleep 0.35; }
has() { node_for "$@" >/dev/null; }

photo() {
  sleep 0.4
  capture "$1"
  test -s "$evidence/$1.png"
  record "Captured $1"
}

# Bound retries on optional follow-up screens; never tap stale coordinates.
see() {
  local i
  for i in 1 2 3; do
    if dump && has "$@"; then return 0; fi
  done
  record "Missing: $*"
  return 1
}

tap_here() {
  local point x y
  point=$(node_for "$1" clickable) || return 1
  read -r x y <<< "$point"
  adb shell input touchscreen tap "$x" "$y"
  sleep 0.3
}

# Back out of a failed panel or player before the next independent scenario.
to_rail() {
  local step
  for step in {1..5}; do
    if dump; then
      if has 'Ana Sayfa' clickable && has 'Filmler' clickable; then return 0; fi
      back
    fi
  done
  return 1
}

rail() {
  local point x y attempt
  to_rail
  point=$(node_for "$1" clickable)
  read -r x y <<< "$point"
  # The expanded menu overlays the first poster. Keep the touch in its
  # icon column and enter the content with the D-pad before tapping a poster.
  adb shell input touchscreen tap "$((x<58 ? x : 58))" "$y"
  for attempt in {1..3}; do
    sleep 0.3
    dump
    if ! has "$1" focused; then return 0; fi
    press RIGHT
  done
  return 1
}

# A failed navigation assertion must not discard other scenarios' evidence.
# The setup script's EXIT trap and HTTP fixture stay in the parent shell.
failures=0
stage() {
  local name=$1 status
  record "START $name"
  set +e
  (
    set -eE
    trap 'record "Failure at line $LINENO in $name"' ERR
    "$name"
  )
  status=$?
  set -e
  if ((status)); then
    failures=$((failures+1))
    record "FAIL $name"
    capture "diagnostics/$name" || true
    if dump; then cp "$xml" "$evidence/diagnostics/$name.xml"; fi
  else
    record "PASS $name"
  fi
}

sign_in() {
  wait_for 'Kumandayla giriş yap' focused
  press CENTER
  tap 'E-posta adresi'
  adb shell input text 'tv-test@example.invalid'
  back
  tap 'Kod gönder'
  tap '6 haneli kod'
  adb shell input text '123456'
  back
  tap 'Giriş yap'
  wait_for 'Ana Sayfa' clickable
  # The live shelf is tested in its own stage. Its absence must not
  # suppress movie, episode and diagnostics captures.
  see 'TRT 1' clickable || record 'Initial live shelf not yet visible'
  sleep 0.7
  photo 01-Ana-Sayfa-Ilk-Acilis
}

home_to_live() {
  local attempt
  see 'Ana Sayfa' focused
  press RIGHT
  sleep 0.45
  dump
  # Touch input during fixture login can consume the first navigation key.
  if has 'Ana Sayfa' focused; then press RIGHT; sleep 0.45; dump; fi
  photo 02-Ana-Sayfa
  if has 'Ana Sayfa' focused; then return 1; fi
  has 'TRT 1' clickable
  # TV focus guides may land on the header action or a card when
  # entering content and remember a different rail entry on return.
  for attempt in {1..6}; do
    if has 'Canlı TV' focused; then break
    elif has 'Ana Sayfa' focused || has 'Ara' focused; then press DOWN
    elif has 'Filmler' focused || has 'Diziler' focused || has 'Favoriler' focused || has 'Hesabım' focused; then press UP
    else press LEFT
    fi
    sleep 0.2
    dump
  done
  has 'Canlı TV' focused
  photo 02b-Ana-Sayfa-Menu
  press CENTER
  see 'Tüm kanallar' clickable
  see 'Orman Günlüğü'
  sleep 0.8
  photo 03-Canli-TV
  has 'TRT 1' focused
}

last_channel() {
  local latest
  latest=$(awk '/Selected fixture channel/ {name=$NF} END{print name}' "$evidence/fixture.log")
  record "Channel path $latest, expected $1.ts"
  test "$latest" = "$1.ts"
}

request_total() {
  awk '/Live stream opened, request/ {n++} END {print n+0}' "$evidence/fixture.log"
}

play_live() {
  local before prior
  if ! dump || ! has 'Tüm kanallar' clickable; then
    rail 'Canlı TV'
    see 'Tüm kanallar' clickable
    photo 03-Canli-TV
  fi
  before=$(start_count)
  if has 'TRT 1' focused; then press CENTER; else tap_here 'TRT 1'; fi
  wait_frame live "$before" 9000
  photo 04-Canli-Oynatici
  last_channel 2
  prior=$(recovery_count)
  curl -fsS -X POST http://127.0.0.1:18788/freeze/live.ts -o /dev/null
  wait_recovery "$prior"
  test "$recovery_ok" = 1
  record "First stream stopped responding; playback recovered within 5000 ms"
}

guide() {
  local before requests check
  requests=$(request_total)
  press DOWN
  see 'Şimdi yayında'
  photo 05-Mini-Rehber
  press RIGHT
  sleep 0.25
  dump
  if has 'Kanal TRT 1' focused; then press RIGHT; fi
  see 'Kanal Kanal D' focused
  photo 06-Mini-Rehber-Onizleme
  last_channel 2
  test "$(request_total)" = "$requests"
  back
  see 'Duraklat' clickable
  has 'TRT 1'
  test "$(request_total)" = "$requests"
  record "Preview and Back kept the first stream"
  press DOWN
  see 'Kanal TRT 1' focused
  press RIGHT
  see 'Kanal Kanal D' focused
  before=$(start_count)
  press CENTER
  wait_frame channel-switch "$before" 9000
  photo 07-Kanal-Gecisi
  last_channel 101
  test "$(request_total)" = "$((requests+1))"
  # Assert one consistent accessibility snapshot. Taking a second UI dump
  # can straddle the automatic hide on a slow software-rendered emulator.
  for check in 1 2 3; do
    if ! dump; then continue; fi
    if has 'Kanal D' && has 'Büyük Macera' && has 'Duraklat' clickable; then break; fi
    if has 'Oynatıcı kontrollerini göster' focused; then press CENTER; fi
  done
  has 'Kanal D'
  has 'Duraklat' clickable
  has 'Büyük Macera'
  adb logcat -d -s FlixifyVlc:I | grep -F 'Switching channel on existing Media3 player'
  back
  see 'Kanal D' focused
  photo 08-Canli-TV-Donus
}

live_grid() {
  local previous='' station
  to_rail
  if ! has 'Tüm kanallar' clickable; then
    rail 'Canlı TV'
    see 'Tüm kanallar' clickable
  fi
  for station in 'TRT 1' 'Kanal D'; do
    if has "$station" focused; then previous=$station; break; fi
  done
  tap_here 'Tüm kanallar'
  see 'Tümü' clickable
  has '25 kanal'
  has 'Ulusal' clickable
  has 'TRT 1' clickable
  photo 09-Tum-Kanallar
  back
  see 'Tüm kanallar' clickable
  if [[ -n "$previous" ]]; then
    see "$previous" focused
    record "Grid Back restored $previous"
  fi
}

without_program() {
  local before
  to_rail
  if ! has 'Tüm kanallar' clickable; then
    rail 'Canlı TV'
    see 'Tüm kanallar' clickable
  fi
  tap_here 'Spor'
  see 'TRT Spor' focused
  # Check the actual title, separately from the channel card's content-desc.
  grep -Fq 'text="TRT Spor"' "$xml"
  if grep -Fq 'dk kaldı' "$xml"; then
    record 'Unexpected program progress without guide data'
    return 1
  fi
  photo 25-Spor-Rehbersiz
  before=$(start_count)
  press CENTER
  wait_frame live-without-program "$before" 9000
  last_channel 116
  photo 26-Spor-Oynatici
  see 'TRT Spor'
  if grep -Eq 'Program süresi|dk kaldı|SIRADAKİ' "$xml"; then
    record 'Unexpected player schedule without guide data'
    return 1
  fi
  back
  see 'TRT Spor' focused
}

# Use fresh playbacks so the protective fallback for multiple failures
# inside one unstable stream is not confused with a first stall.
repeat_recovery() {
  local attempt before prior opened
  see 'TRT Spor' focused
  for attempt in {2..10}; do
    before=$(start_count)
    prior=$(recovery_count)
    opened=$(request_total)
    press CENTER
    wait_frame "restart-$attempt" "$before" 9000
    last_channel 116
    sleep 2
    test "$(request_total)" = "$((opened+1))"
    recovery_ok=0
    curl -fsS -X POST http://127.0.0.1:18788/freeze/live.ts -o /dev/null
    wait_recovery "$prior"
    test "$recovery_ok" = 1
    grep -Fq "Fixture froze /live.ts at GET count $((opened+1))" "$evidence/fixture.log"
    test "$(request_total)" = "$((opened+2))"
    last_channel 116
    back
    see 'TRT Spor' focused
    record "Recovery $attempt kept the same channel and restored focus"
  done
  test "$(recovery_count)" = 10
}

# Exercise the *home* channel order past the original 14-item shelf.
# Use the focused card as feedback instead of timing a blind burst of presses.
cross_boundary() {
  local before requests attempt
  rail 'Ana Sayfa'
  see 'TRT 1' clickable
  before=$(start_count)
  tap_here 'TRT 1'
  wait_frame home-live "$before" 9000
  last_channel 2
  requests=$(request_total)
  press DOWN
  see 'Kanal TRT 1' clickable
  # Traverse several cards at remote repeat speed, then inspect each remaining
  # step so a dropped directional press cannot select the wrong channel.
  for attempt in {1..9}; do press RIGHT; sleep 0.25; done
  dump
  for attempt in {1..7}; do
    if has 'Kanal Beyaz TV' focused; then break; fi
    press RIGHT
    sleep 0.2
    dump
  done
  has 'Kanal Beyaz TV' focused
  photo 10-Kanal-14-Onizleme
  test "$(request_total)" = "$requests"
  before=$(start_count)
  press CENTER
  wait_frame channel-14 "$before" 9000
  last_channel 112
  press DOWN
  see 'Kanal Beyaz TV' focused
  press RIGHT
  see 'Kanal DMAX' focused
  photo 11-Kanal-15-Onizleme
  last_channel 112
  before=$(start_count)
  press CENTER
  wait_frame channel-15 "$before" 9000
  last_channel 113
  test "$(request_total)" = "$((requests+2))"
  photo 12-Kanal-15-Oynatici
  back
  see 'DMAX' focused
  photo 13-Ana-Sayfa-Donus
}

live_settings() {
  local before
  rail 'Canlı TV'
  see 'TRT 1' clickable
  before=$(start_count)
  tap_here 'TRT 1'
  wait_frame live-settings "$before" 9000
  see 'Oynatıcı ayarları' clickable
  tap_here 'Oynatıcı ayarları'
  see 'Görüntü boyutu'
  photo 22-Canli-Ayarlar
  tap_here 'Ses seviyesi'
  see 'Sesi azalt' clickable
  photo 27-Canli-Ses-Seviyesi
  back
  see 'Ses seviyesi' focused
  back
  see 'Duraklat' clickable
  back
  see 'TRT 1' focused
}

channel_keys() {
  local before requests
  to_rail
  if ! has 'Tüm kanallar' clickable; then
    rail 'Canlı TV'
    see 'Tüm kanallar' clickable
  fi
  before=$(start_count)
  if has 'TRT 1' focused; then press CENTER; else tap_here 'TRT 1'; fi
  wait_frame channel-key-start "$before" 9000
  last_channel 2
  requests=$(request_total)
  before=$(start_count)
  adb shell input keyevent KEYCODE_CHANNEL_UP
  wait_frame channel-key-up "$before" 9000
  last_channel 101
  before=$(start_count)
  adb shell input keyevent KEYCODE_CHANNEL_DOWN
  wait_frame channel-key-down "$before" 9000
  last_channel 2
  test "$(request_total)" = "$((requests+2))"
  back
  see 'TRT 1' focused
}

home_previews() {
  rail 'Ana Sayfa'
  see 'Sonraki öne çıkan' clickable
  tap_here 'Sonraki öne çıkan'
  photo 23-Ana-Sayfa-Vitrin
  see 'Kategoriler' clickable
  tap_here 'Kategoriler'
  see 'Kategori ara'
  photo 24-Ana-Sayfa-Kategoriler
  back
}

# The first OK may only wake a hidden controller if the screenshot took a
# long time. Only press again on the confirmed pause button or wake target.
pause_with_remote() {
  local attempt
  for attempt in 1 2 3; do
    press CENTER
    sleep 0.5
    if ! dump && ! dump && ! dump; then
      record 'Could not inspect player focus after OK'
      return 1
    fi
    if has 'Oynat' focused; then return 0; fi
    if ! has 'Duraklat' focused && ! has 'Oynatıcı kontrollerini göster' focused; then
      record 'Unexpected player focus after OK'
      return 1
    fi
  done
  record 'Player did not pause with the remote'
  return 1
}

# Test a loaded image, not the cursor or loading indicator. The label changes
# only after Android has decoded the selected image and fired Image.onLoad.
preview_label() {
  printf 'Sahne önizlemesi %d:%02d' "$(($1 / 60))" "$(($1 % 60))"
}

preview_test() {
  local origin target
  origin=$(timeline_seconds)
  record "Paused at $origin seconds"
  target=$((origin + 10))
  press UP
  sleep 0.6
  press RIGHT
  wait_for "$(preview_label "$target")" focused
  photo 28-Film-Sahne
  press RIGHT
  wait_for "$(preview_label "$((target+10))")" focused
  photo 29-Film-Ileri
  back
  see 'Oynat' focused
  wait_position "$origin"
  record "Back preserved position $origin"
  press UP
  sleep 0.6
  press RIGHT
  press RIGHT
  press LEFT
  wait_for "$(preview_label "$target")" focused
  press CENTER
  see 'Oynat' focused
  wait_position "$target"
  photo 30-Film-Secildi
  record "OK committed position $target"
}

film() {
  local before action
  rail 'Filmler'
  see 'Big Buck Bunny' clickable
  before=$(start_count)
  tap_here 'Big Buck Bunny'
  wait_frame film "$before" 5500
  sleep 1.1
  photo 14-Film-Oynatici
  pause_with_remote
  photo 15-Film-Duraklatildi
  preview_test
  # Use the D-pad to traverse a paused timeline, then restore focus on Back.
  press RIGHT
  see '10 saniye geri sar' focused
  press RIGHT
  see '10 saniye ileri sar' focused
  photo 15b-Film-Sarma
  for action in 'Ses seviyesi' 'Ses parçaları' 'Altyazılar' 'Oynatıcı ayarları'; do
    press RIGHT
    see "$action" focused
  done
  press CENTER
  see 'Oynatma hızı'
  photo 16-Film-Ayarlari
  back
  see 'Oynatıcı ayarları' focused
  press RIGHT
  see 'Tam ekran' focused
  press CENTER
  photo 17-Film-Tam-Ekran
  press CENTER
  see 'Tam ekran' clickable
  back
  see 'Big Buck Bunny' clickable
}

episode() {
  local before
  rail 'Diziler'
  see 'Orman Günlüğü' clickable
  tap_here 'Orman Günlüğü'
  see '1. Sezon · İlk Bölüm' focused
  before=$(start_count)
  press CENTER
  wait_frame episode "$before" 5500
  sleep 1
  photo 18-Dizi-Oynatici
  pause_with_remote
  local origin
  origin=$(timeline_seconds)
  press UP
  sleep 0.6
  press RIGHT
  wait_for "$(preview_label "$((origin+10))")" focused
  photo 31-Bolum-Sahne
  press RIGHT
  wait_for "$(preview_label "$((origin+20))")" focused
  photo 32-Bolum-Ileri
  press DOWN
  see 'Oynat' focused
  wait_position "$origin"
  tap_here 'Sezonlar ve bölümler'
  see '1. Sezon · İkinci Bölüm' clickable
  photo 19-Dizi-Bolumler
  back
  see 'Ses parçaları' clickable
  tap_here 'Ses parçaları'
  see 'Paneli kapat'
  photo 20-Ses-Parcalari
  tap_track 'Alternatif|Türkçe|Turkish|Track 2|Parça 2'
  wait_track_selected audio
  tap 'Altyazılar'
  see 'Altyazı kapalı'
  photo 21-Altyazilar
  tap_track 'Deneme|Almanca|Deutsch|German|Track 1|Parça 1'
  wait_track_selected subtitles
  back
  see '1. Sezon · İlk Bölüm' focused
}

sign_in
if [[ ${TV_FRAMES:-false} == true ]]; then
  source .github/tests/expo-tv/frame-routes.sh
  stage frame_comparison
  record "Failed comparisons: $failures"
  exit "$failures"
fi
stage home_to_live
stage play_live
stage guide
stage live_grid
stage cross_boundary
stage film
stage episode
stage live_settings
stage home_previews
stage channel_keys
stage without_program
stage repeat_recovery

adb shell dumpsys gfxinfo "$package" >"$evidence/gfxinfo.txt"
adb shell dumpsys gfxinfo "$package" framestats >"$evidence/framestats.txt"
adb shell dumpsys meminfo "$package" >"$evidence/meminfo.txt"
record "Failed scenarios: $failures"
test "$failures" = 0
