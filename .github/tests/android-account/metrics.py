"""Aggregate emulator timings only. Never export ADB output or layer names."""
import math
import re
import shlex
import subprocess
import time

_PACKAGE = "vip.flixify.tv.expo.test20018"
_PENDING = 2**63 - 1
_ui_start = None
_logs_reset = False


def _adb(*args, timeout=3):
    try:
        result = subprocess.run(["adb", *args], stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=timeout)
        if result.returncode == 0:
            return result.stdout.decode("utf-8", "replace")
    except (OSError, subprocess.TimeoutExpired):
        pass
    return None


def _percentile(values, fraction):
    if values:
        return round(sorted(values)[math.ceil(len(values) * fraction) - 1], 2)


def reset_ui():
    global _ui_start
    ok = _adb("shell", "dumpsys", "gfxinfo", _PACKAGE, "reset") is not None
    _ui_start = time.monotonic() if ok else None


def ui_stats():
    elapsed = round((time.monotonic() - _ui_start) * 1000) if _ui_start is not None else None
    data = _adb("shell", "dumpsys", "gfxinfo", _PACKAGE, "framestats") if elapsed is not None else ""

    def counter(label):
        match = re.search(r"^\s*" + label + r":\s*(\d+)", data or "", re.M)
        return int(match[1]) if match else None

    total, janky = counter("Total frames rendered"), counter("Janky frames")
    # The framestats ring is a subset of the totals. API levels differ in column order.
    durations, columns = [], []
    for line in (data or "").splitlines():
        fields = line.strip().split(",")
        if fields[0] == "Flags":
            columns = fields
        elif columns and fields[0] == "0":
            try:
                start, end = (int(fields[columns.index(k)]) for k in ("IntendedVsync", "FrameCompleted"))
                if 0 < start < end < _PENDING:
                    durations.append((end - start) / 1e6)
            except (IndexError, ValueError):
                continue
    return dict(duration_ms=elapsed, frames=total, janky_frames=janky,
                janky_pct=round(100 * janky / total, 2) if total and janky is not None else None,
                sampled_frames=len(durations), p50_ms=_percentile(durations, .5),
                p95_ms=_percentile(durations, .95), max_ms=_percentile(durations, 1))


def reset_player():
    global _logs_reset
    _logs_reset = _adb("logcat", "-c") is not None


def _events(timeout=3):
    raw = _adb("logcat", "-d", "-v", "raw", "-s", "FlixifyVlc:I", timeout=timeout) if _logs_reset else None
    starts = re.findall(r"^startup decoder=(media3|mediacodec|vlc) output=surface attempts=\d+ "
                        r"openMs=-?\d+ dataMs=(-?\d+) trackMs=-?\d+ decodeMs=-?\d+ "
                        r"outputMs=-?\d+ frameMs=(\d+)$", raw or "", re.M)
    recoveries = [int(t) for t in re.findall(r"^live-recovered elapsedMs=(\d+)$", raw or "", re.M)]
    decoder, data, frame = starts[0] if starts else (None, "-1", None)

    def count(pattern):
        return len(re.findall("^" + pattern, raw, re.M)) if raw is not None else None

    return dict(decoder=decoder, first_data_ms=int(data) if int(data) >= 0 else None,
                first_frame_ms=int(frame) if frame else None, startups=count("startup decoder="),
                retries=count("retry "), fallbacks=count("fallback "), recoveries=count("live-recovered "),
                max_recovery_ms=max(recoveries, default=None),
                reused_player=count("Switching channel on existing Media3 player"))


def _layers():
    listing = _adb("shell", "dumpsys", "SurfaceFlinger", "--list") or ""
    candidates = [s for s in listing.splitlines() if _PACKAGE in s and "SurfaceView" in s]
    return sorted(candidates, key=lambda s: ("BLAST" not in s, not s.startswith("SurfaceView")))[:3]


def _presents(layer):
    raw = _adb("shell", "dumpsys SurfaceFlinger --latency " + shlex.quote(layer), timeout=1) or ""
    # Triples contain desired, actual presentation and ready times in ns.
    return {int(t) for t in re.findall(r"^\s*\d+[ \t]+(\d+)[ \t]+\d+\s*$", raw, re.M)
            if 0 < int(t) < _PENDING}


def _video(seconds):
    # Exclude pre-existing frames (especially on a reused channel surface).
    layers = _layers() if seconds else []
    baseline = {s: max(_presents(s), default=0) for s in layers}
    samples, last = {}, {}
    start = refresh = time.monotonic()
    deadline = start + seconds
    while time.monotonic() < deadline:
        time.sleep(min(.85, max(0, deadline - time.monotonic())))
        if time.monotonic() - refresh >= 4:
            layers, refresh = _layers(), time.monotonic()
        for s in layers:
            seen = samples.setdefault(s, set())
            fresh = {t for t in _presents(s) if t > baseline.get(s, 0)} - seen
            if fresh:
                seen.update(fresh)
                last[s] = time.monotonic()
    end = time.monotonic()
    # Never combine timestamps from parent/child layers or separate surfaces.
    best = max(samples, key=lambda s: len(samples[s]), default=None)
    frames = sorted(samples.get(best, ()))
    gaps = [(b - a) / 1e6 for a, b in zip(frames, frames[1:])]
    return dict(sample_ms=round((end - start) * 1000), video_frames=len(frames) or None,
                video_span_ms=round(sum(gaps)) if gaps else None, video_max_gap_ms=_percentile(gaps, 1),
                video_p95_gap_ms=_percentile(gaps, .95), video_surfaces=len(last),
                video_gaps_250ms=sum(x >= 250 for x in gaps) if gaps else None,
                video_tail_ms=round((end - last[best]) * 1000) if frames else None)


def measure_player(seconds=30):
    deadline = time.monotonic() + 24
    events = _events()
    while _logs_reset and events["first_frame_ms"] is None and time.monotonic() < deadline:
        time.sleep(min(.45, max(0, deadline - time.monotonic())))
        remaining = deadline - time.monotonic()
        if remaining < .1:
            break
        latest = _events(timeout=min(3, remaining))
        if latest["startups"] is not None:
            events = latest
    if events["first_frame_ms"] is None:
        return {**events, **_video(0)}
    video = _video(max(0, min(seconds, 120)))
    final = _events()
    return {**(final if final["first_frame_ms"] is not None else events), **video}
