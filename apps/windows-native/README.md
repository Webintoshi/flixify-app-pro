# Flixify Pro for Windows

Dedicated Qt Quick / native libVLC client for Windows 10 1809+ and Windows 11 x64. The initial distribution is an **unsigned TEST build**, with an installer for the current user and a portable diagnostic ZIP. No personal signing certificate or automatic public release is configured.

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

The `Windows native packages` GitHub workflow runs on `windows-2022` after Windows source changes on a configured build branch, or manually. It uses pinned action commits, verified official archives, a neutral `C:/flixify` source/build path, two compile jobs, bounded downloads and disk checks.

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

The portable ZIP includes the same runtime and diagnostic screenshots/reports. Fixture media, test executables, temporary profiles and build caches are excluded. `verify_install.ps1` checks that the installer is unsigned and records that status honestly. Windows may show SmartScreen or unknown-publisher warnings; this project makes no warning-free claim.

The workflow fails when compilation, deployment, smoke evidence, dependencies, privacy checks, installer or hashes are incomplete. A failed run may upload diagnostic logs, but cannot upload a verified package artifact.

## Microsoft Store installation

The Store package wraps the verified x64 Windows runtime and registers Flixify in Start. The Windows runner tests installation and launch with a separate QA identity and a short-lived certificate trusted only in that test runner. Its install report is in `proof/store-install.json`.

Reserve **Flixify Pro** in Microsoft Partner Center. Run the Windows workflow with the package name, publisher distinguished name, and publisher display name copied exactly from **Product identity**. The **Store Submission** artifact contains the MSIX to upload to Partner Center and its SHA-256 checksum. Microsoft signs the package when it passes Store certification and is published.

After the Store listing is live, use the listing URL for the Windows install button on flixify.vip. The customer flow is **Open Microsoft Store → Install → Open Flixify Pro**. The Store listing shows the publisher.

## Smoke harness contract

```text
ui_smoke.exe --output <proof-directory> --media <local-file> --codec-fixtures <tests/media> --artwork-dir <fixture-artwork>
```

The harness writes `smoke.json` with boolean `passed`, `localMediaPlaying` and `fixtureHttp`, all true only after the associated checks, plus `codecFixtures.tsMp2` and `codecFixtures.mkvTracks`, and nonempty rendered `home.png`, `live.png`, `search.png`, `series.png`, `account.png`, `player.png`, `ts-player.png` and `mkv-player.png`. The codec clips are synthetic test-only files whose SHA256 digests are checked against their committed provenance before the smoke harness runs. They are excluded from the installed and portable payloads. Packaging generates an original 60-second moving AVI test pattern locally; no production account, provider content or remote test movie is used.

Original website favicon is copied verbatim to `resources/app.ico`. Original wordmark, app image and poster navigation sound are embedded under `/brand/`. See `CONTRACT.md` for app/QML interfaces and `licenses/` for distribution notices.
