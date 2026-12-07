# Flixify Pro for Windows

Dedicated Qt Quick / native libVLC client for Windows 10 1809+ and Windows 11 x64. The installer runs for the current user. Release packaging supports a directly downloadable, Authenticode-signed EXE.

The current provider-session API, viewer-device catalog/media requests, DPAPI session storage, source-scoped library and absolute expiry policies live in this client. The old `viewer-native-qt` client and its workflow remain separate.

## Build

Use MSVC 2022 x64 toolset 14.44, CMake 3.31.6, Ninja 1.11.1.3 and Qt 6.11.3 `msvc2022_64`. All official Qt/VLC/NSIS downloads and SHA256 pins are recorded in `scripts/dependencies.lock.json`. Qt Multimedia supplies the existing navigation sound; VLC supplies video playback and codecs.

In a 64-bit MSVC developer PowerShell:

```powershell
python -m pip install --require-hashes --no-deps --only-binary=:all: -r scripts/build-tools-windows.txt
python scripts/provision.py --root C:/flixify
# Provisioning reports the Qt prefix and runtime paths. Set QT_ROOT accordingly.
$env:QT_ROOT = 'C:/flixify/Qt/6.11.3/msvc2022_64'
$env:PATH = "$env:QT_ROOT/bin;$env:PATH"
cmake -S . -B C:/flixify/build -G Ninja -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=ON "-DCMAKE_PREFIX_PATH=$env:QT_ROOT"
cmake --build C:/flixify/build --parallel 2
ctest --test-dir C:/flixify/build --output-on-failure --no-tests=error
```

Production target: `FlixifyWindows` (output `Flixify Pro.exe`). Test targets: `catalog_test`, `repository_test`, `player_policy_test`, `analytics_test`, `player_test`, `bridge_test`, `ui_smoke`. The first six plus packaging policy tests run through CTest. `player_test` runs the production player against a controlled VLC function table, including blocked startup, polling, controls and cancellation. `ui_smoke` needs the deployed Qt/VLC runtime and runs separately during packaging.

For macOS development-only UI review, point `QT_ROOT` at a Qt 6.10+ desktop SDK and use `cmake --preset local-qa`, `cmake --build --preset local-qa`, and `ctest --preset local-qa`. This does not produce or validate a Windows package. Qt Multimedia is optional for local compilation, but is included and required by the Windows package input set.

## Package and evidence

The `Windows native EXE packages` GitHub workflow runs on `windows-2022` after a push to a configured build branch, or manually. It uses pinned action commits, verified official archives, a neutral `C:/flixify` source/build path, two compile jobs, bounded downloads and disk checks.

Packaging deploys Qt/QML/compiler libraries, the full VLC plugin tree and upstream notices. `qt.conf` keeps Qt plugin discovery in the package; VLC loads only its bundled `libvlc.dll`, `libvlccore.dll` and `plugins/` tree. A separately installed VLC is unnecessary. Production binaries contain no bundled account or fixture switch; loopback fixtures belong to test executables.

The package gate requires:

- Passing catalog, repository, player-policy, GUI responsiveness and packaging checks.
- A rendered fixture session with home/live/search/series/account/player PNGs, TS/MP2 and MKV playback screenshots, successful local-media playback, and verified multiple audio/subtitle track switching.
- AMD64 PE import closure against bundled libraries and Windows system DLLs.
- An owned-content privacy scan, no debug symbols, and preserved upstream license/provenance files.
- A real NSIS installer, current-user desktop and Start Menu shortcuts, matching installed executable, launch through the actual desktop shortcut, normal shutdown, and upgrade/uninstall checks preserving user files and unrelated shortcuts.
- Versioned TEST EXE/portable ZIP, SHA256SUMS and machine-readable proof reports.

Uninstall removes only the generated list of shipped files and empty app directories; additional user-created files remain.

VLC initialization, decoding controls, snapshots and disposal are serialized on one private worker. Pending snapshots and control intents are bounded; canceled sessions and stale results cannot update the current item. The native surface remains alive until teardown drains. Resume intent is kept separate from decoder-confirmed progress so an interrupted seek cannot overwrite saved progress or falsely complete an episode.

The player follows the native Mac control hierarchy: compact icon tools, bottom title, white timeline, two-second idle hide, audio/subtitle/episode/EPG panels, rate/aspect settings and fullscreen. Windows uses its own vector rendering and Segoe UI rather than Apple-specific system assets.

The unsigned test build includes a portable ZIP with the same runtime and diagnostic screenshots and reports. The package excludes fixture media, test executables, temporary profiles and build caches. `verify_install.ps1` records and checks the signing status for each distribution mode.

The workflow fails when compilation, deployment, smoke evidence, dependencies, privacy checks, installer or hashes are incomplete. A failed run may upload diagnostic logs, but cannot upload a verified package artifact.

## Direct Windows EXE release

On the signing workstation, connect the publisher's publicly trusted Windows code-signing certificate through the provider's hardware token or signing service. Make the certificate and key provider accessible to SignTool from the current user's `Personal` certificate store. Locate the Windows SDK `signtool.exe` and identify the certificate using its thumbprint.

Run the normal Windows package command with the same build, verified dependency and artwork paths plus `--signtool <path-to-signtool.exe>` and `--signing-thumbprint <certificate-thumbprint>`. The build signs the app, uninstaller and installer with SHA-256 and applies an RFC 3161 timestamp to each signature. Windows verifies the signatures against the selected certificate and exercises installation, launch, upgrade and removal before the package writes its release checksum.

The release output is `Flixify-Pro-Windows-<version>-x64-Setup.exe`. Verify the installer on a clean Windows system with default certificate trust and compare its SHA-256 with `SHA256SUMS.txt` before replacing the download on `/indir`. SmartScreen may show a reputation prompt for a new download with a valid Authenticode signature.

The dedicated signing QA branch uses an ephemeral certificate chain on its Windows runner. GitHub Actions retains the install and signature reports. The QA chain and installer stay on the runner.

## Smoke harness contract

```text
ui_smoke.exe --output <proof-directory> --media <local-file> --codec-fixtures <tests/media> --artwork-dir <fixture-artwork>
```

The harness writes `smoke.json` with boolean `passed`, `localMediaPlaying` and `fixtureHttp`, all true only after the associated checks, plus `codecFixtures.tsMp2` and `codecFixtures.mkvTracks`, and nonempty rendered `home.png`, `live.png`, `search.png`, `series.png`, `account.png`, `player.png`, `ts-player.png` and `mkv-player.png`. The codec clips are synthetic test-only files whose SHA256 digests are checked against their committed provenance before the smoke harness runs. They are excluded from the installed and portable payloads. Packaging generates an original 60-second moving AVI test pattern locally; no production account, provider content or remote test movie is used.

Original website favicon is copied verbatim to `resources/app.ico`. Original wordmark, app image and poster navigation sound are embedded under `/brand/`. See `CONTRACT.md` for app/QML interfaces and `licenses/` for distribution notices.
