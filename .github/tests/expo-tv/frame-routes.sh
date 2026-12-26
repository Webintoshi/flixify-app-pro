# Sourced only by the isolated TV pilot after its playback tests. The two
# variants use the same emulator, catalog, native runtime and remote commands.
set_variant() {
  printf '{"variant":"%s"}\n' "$1" > "$RUNNER_TEMP/flixify-ui-media/tv-variant.json"
}

frame_path() {
  adb shell 'for k in RIGHT RIGHT RIGHT LEFT LEFT LEFT; do
    input dpad keyevent KEYCODE_DPAD_$k || exit 1
    sleep 0.32
  done'
}

sample_frames() {
  local label=$1 origin=$2 round path
  wait_for "$origin" focused
  frame_path
  see "$origin" focused
  sleep 0.6
  for round in {1..5}; do
    path="$evidence/routes/$block-$variant-$label-$round"
    adb shell dumpsys gfxinfo "$package" reset >/dev/null
    adb shell log -t TVRoute "start-$block-$label-$round"
    frame_path
    sleep 0.55
    adb shell dumpsys gfxinfo "$package" framestats > "$path.txt"
    adb logcat -d -v raw -s TVRoute:I ReactNativeJS:I |
      awk -v marker="start-$block-$label-$round" 'index($0,marker){seen=1; next} seen && /TV focus / {sub(/^.*TV focus /, ""); print}' > "$path.focus"
    grep -q 'Total frames rendered:' "$path.txt"
    record "Frames $block $variant $label $round  focus events $(wc -l < "$path.focus")"
  done
  see "$origin" focused
}

frame_block() {
  local block=$1 variant=$2 pid before n
  record "TV navigation block $block $variant"
  set_variant "$variant"
  adb shell am force-stop "$package"
  adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p "$package" | grep -F 'Status: ok'
  wait_for 'TRT 1' clickable
  pid=$(adb shell pidof "$package" | tr -d '\r')
  adb logcat --pid="$pid" -d -s ReactNativeJS:I | grep -F "TV variant $variant"
  for n in 1 2; do
    if has 'TRT 1' focused; then break; fi
    has 'Ana Sayfa' focused
    press RIGHT
    sleep 0.6
    dump
  done
  sample_frames home 'TRT 1'
  rail 'Canlı TV'
  see 'Tüm kanallar' clickable
  sample_frames live 'TRT 1'
  before=$(start_count)
  press CENTER
  wait_frame "route-$block" "$before" 9000
  last_channel 2
  before=$(request_total)
  press DOWN
  sample_frames guide 'Kanal TRT 1'
  test "$(request_total)" = "$before"
  back
  back
  see 'TRT 1' focused
}
frame_comparison() {
  mkdir -p "$evidence/routes"
  adb logcat -d -s AndroidRuntime:E ReactNativeJS:I FlixifyVlc:I >"$evidence/routes/pilot-android.log"
  frame_block 1 previous
  frame_block 2 current
  frame_block 3 current
  frame_block 4 previous
}
