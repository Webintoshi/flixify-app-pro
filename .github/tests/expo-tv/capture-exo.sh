#!/usr/bin/env bash
# Run from the repository root in the isolated Google TV emulator job.
set -euo pipefail
pkg=vip.flixify.tv.expo.preview
py="$RUNNER_TEMP/venv/bin/python"
mkdir -p evidence
failed=0
fail() {
  echo "Failed: $*" | tee -a evidence/errors.log >&2
  failed=1
}

player_log() {
  timeout 6 adb logcat -d -s FlixifyPlayer:I ReactNativeJS:I |
    grep -E 'FlixifyPlayer[ :]|FlixifyFixture displayed ' || true
}
cleanup() {
  player_log > evidence/android.log
  timeout 6 adb reverse --remove tcp:18733 || true
  kill "$server" 2>/dev/null || true
  wait "$server" 2>/dev/null || true
}
"$py" .github/tests/expo-tv/serve-exo-media.py "$RUNNER_TEMP/media" \
  "$RUNNER_TEMP/cert.pem" "$RUNNER_TEMP/key.pem" >evidence/fixture.log 2>&1 &
server=$!
trap cleanup EXIT
curl -fsS -I --retry 6 --retry-connrefused --retry-delay 1 --max-time 8 \
  --cacert "$RUNNER_TEMP/cert.pem" --resolve localhost:18733:127.0.0.1 \
  --noproxy '*' https://localhost:18733/clip.mp4
adb reverse tcp:18733 tcp:18733
adb install --no-incremental -r clients/expo-tv/android/app/build/outputs/apk/release/app-release.apk
adb install --no-incremental -r "$RUNNER_TEMP/remote.apk" || fail 'remote install'
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard || true

# Wait for a new rendered frame / audio startup, not just the Activity launch.
startup_count() { player_log | awk '/startup decoder=media3 output=/{n++} END{print n+0}'; }
wait_output() {
  local name=$1 count=$2 kind=${3:-surface} event deadline=$((SECONDS + 40))
  while (( SECONDS < deadline )); do
    event=$(player_log | awk -v n="$count" -v matchkind="output=$kind " \
      '/startup decoder=media3 output=/ && ++i>n && index($0,matchkind) {print;exit}')
    if [[ -n "$event" ]]; then
      echo "$name $event" | tee -a evidence/startups.log
      sleep .65
      return
    fi
    sleep .35
  done
  fail "No new $kind output for $name"
}
launch() {
  local before
  before=$(startup_count)
  timeout 45 adb shell am start -S -W -a android.intent.action.VIEW \
    -d "flixifytest://player/$1" -n "$pkg/.MainActivity" || fail "launch $1"
  wait_output "$1" "$before" "${2:-surface}"
}
press() { timeout 8 adb shell input keyevent "KEYCODE_$1" || fail "remote $1"; }
valid_png() {
  "$py" - "$1" <<'PY'
from PIL import Image
import sys
with Image.open(sys.argv[1]) as frame:
    frame.load()
    if frame.format != 'PNG' or frame.width < 960 or frame.width <= frame.height:
        sys.exit(1)
    lo, hi = frame.convert('L').getextrema()
    if hi - lo < 12:
        sys.exit(1)
PY
}
shot() {
  local name=$1 file="$RUNNER_TEMP/$1.png"
  for _ in 1 2 3; do
    if timeout 15 adb exec-out screencap -p > "$file" && valid_png "$file"; then
      mv "$file" "evidence/$name.png"
      return
    fi
    sleep .8
  done
  fail "screenshot $name"
}

launch live
shot live
press DPAD_DOWN
sleep .8
shot guide-opening
sleep 3
shot guide
before=$(startup_count)
press DPAD_RIGHT
sleep .9
shot guide-focus
press DPAD_CENTER
wait_output channel "$before"
shot channel
launch radio audio
shot radio
# Transition between audio-only and video on the same mounted surface.
before=$(startup_count)
press CHANNEL_DOWN
wait_output from-radio "$before"
shot from-radio
before=$(startup_count)
press CHANNEL_UP
wait_output back-to-radio "$before" audio
shot back-to-radio
if (( $(player_log | grep -c 'Switching channel on existing Media3 player') < 3 )); then
  fail 'missing Media3 channel reuse'
fi
launch episode
shot episode

# Keep independent screenshots even when instrumentation fails to attach.
launch movie
shot movie-backup
press MEDIA_PLAY_PAUSE
sleep .9
shot paused-backup
press DPAD_UP
sleep .8
press DPAD_RIGHT
sleep 1.5
shot preview-backup
press DPAD_CENTER
sleep 1.8
shot selected-backup

before=$(startup_count)
timeout 170 adb shell am instrument -w vip.flixify.tv.qa.remote/.ExoRemote \
  | tee evidence/instrumentation.log || fail 'instrumentation run'
grep -qF 'INSTRUMENTATION_RESULT: status=completed' evidence/instrumentation.log || fail 'instrumentation result'
grep -qF 'INSTRUMENTATION_CODE: -1' evidence/instrumentation.log || fail 'instrumentation exit code'
for name in movie paused preview selected resumed right-hold right-release left-hold left-release; do
  file="$RUNNER_TEMP/$name.png"
  if timeout 16 adb pull "/sdcard/Android/data/$pkg/files/$name.png" "$file" && valid_png "$file"; then
    mv "$file" "evidence/$name.png"
  else
    fail "instrumented screenshot $name"
  fi
done
wait_output instrumented-movie "$before"
exit "$failed"
