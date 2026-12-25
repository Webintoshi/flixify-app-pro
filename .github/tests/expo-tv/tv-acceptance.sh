#!/usr/bin/env bash
set -euo pipefail

apk=$1
build=$2
sha=$(cut -d ' ' -f1 "$apk.sha256")
entry_result=0
playback_result=0

bash .github/tests/expo-tv/launch-smoke.sh "$apk" "$sha" "$(node -p 'require("./clients/expo-tv/app.json").expo.android.package')" x86_64 "$build" true || entry_result=$?
bash .github/tests/expo-tv/http-smoke.sh || playback_result=$?
printf 'TV_QA_RESULT entry=%s playback=%s sha256=%s\n' "$entry_result" "$playback_result" "$sha"
test "$entry_result" -eq 0
test "$playback_result" -eq 0
