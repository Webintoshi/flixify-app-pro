"""Supervised TV test. Never export a screen, log, session or stream address."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

import metrics

PKG = "vip.flixify.tv.expo.test20018"
TEMP = Path(os.environ["RUNNER_TEMP"])
XML = "/sdcard/screen-check.xml"
report = {}
nodes = []


def seal(name, fields):
    subprocess.run(["openssl", "cms", "-encrypt", "-binary", "-aes256", "-outform", "DER",
                    "-out", str(TEMP / (name + ".cms")), str(Path(__file__).with_name("receiver.pem"))],
                   input=json.dumps(fields).encode(), stderr=subprocess.DEVNULL, check=True)


def shell(*args):
    return subprocess.check_output(["adb", "shell", *map(str, args)], stderr=subprocess.DEVNULL,
                                   timeout=10)


def refresh():
    nodes.clear()
    try:
        shell("uiautomator", "dump", XML)
        nodes.extend(ET.fromstring(shell("cat", XML)).iter("node"))
        return bool(nodes)
    except (ET.ParseError, subprocess.SubprocessError):
        return False


def labels(node):
    return [node.get("content-desc", ""), node.get("text", "")]


def contents():
    return "\n".join(value for node in nodes for value in labels(node) if value)


def target(text, clickable=True):
    for node in nodes:
        if clickable and node.get("clickable") != "true":
            continue
        if text in labels(node):
            return node
    if clickable:
        for node in reversed(nodes):
            if node.get("clickable") == "true" and any(text in labels(c) for c in node.iter("node")):
                return node
    return None


def tap(node, rail=False):
    x0, y0, x1, y1 = map(int, re.findall(r"\d+", node.get("bounds")))
    x = (x0 + x1) // 2
    shell("input", "touchscreen", "tap", min(x, 58) if rail else x, (y0 + y1) // 2)
    time.sleep(.35)


def key(name):
    shell("input", "keyevent", "KEYCODE_" + name)


def wait_until(predicate, seconds=14):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if refresh() and predicate():
            return True
        time.sleep(.45)
    return False


def code():
    match = re.search(r"(?:^|\n)(?:Eşleştirme kodu )?([A-HJ-NP-Z]{4}-[A-HJ-NP-Z]{4})(?:\n|$)", contents())
    if match and ("Kumandayla giriş yap" in contents() or "TV’ye giriş için QR kodu" in contents()):
        return match[1]


def reason(default):
    for text, name in [("reddedildi", "denied"), ("süresi doldu", "expired"),
                       ("etkin kişisel yayın hattı bulunamadı", "no_line"),
                       ("Bağlantı kurulamadı", "connection"), ("doğrulanamadı", "invalid"),
                       ("yüklenemedi", "catalog_error"), ("Yayın açılamadı", "player_error")]:
        if text in contents():
            return name
    match = re.search(r"tamamlanamadı \(([45]\d\d)\)", contents())
    return "http_" + match[1] if match else default


def prepare(turn):
    if turn == "1":
        shell("am", "start", "-W", "-a", "android.intent.action.MAIN", "-c",
              "android.intent.category.LEANBACK_LAUNCHER", "-p", PKG)
    else:
        if not wait_until(lambda: target("Kodu yenile") is not None and reason("") == "expired"):
            return False
        tap(target("Kodu yenile"))
    if not wait_until(code, 42):
        report["state"] = reason("missing_code")
        report["app_visible"] = any(node.get("package") == PKG for node in nodes)
        report["login_visible"] = "Kumandayla giriş yap" in contents()
        report["qr_visible"] = "TV’ye giriş için QR kodu" in contents()
        report["renew_visible"] = "Kodu yenile" in contents()
        return False
    # The phone challenge only. Device secret and tokens stay inside Android.
    seal("screen-" + turn, {"code": code(), "time": int(time.time())})
    return True


def rail_visible():
    return target("Ana Sayfa") is not None and target("Canlı TV") is not None


def wait_phone():
    deadline = time.monotonic() + 225
    while time.monotonic() < deadline:
        if refresh():
            if rail_visible():
                return "ready"
            state = reason("")
            if state in ("denied", "expired", "no_line") or state.startswith("http_"):
                return state
            if target("Kodu yenile") is not None:
                return "ended"
        time.sleep(1.6)
    return reason("timeout")


# Only select an identifiable free-to-air channel on the existing subscription.
STATIONS = ["TRT 1", "TRT Haber", "TRT 2", "ATV", "Kanal D", "Show TV", "Star TV",
            "TV8", "NOW", "TRT Belgesel", "NTV", "CNN Türk", "TRT Spor"]


def station(node, guide):
    if node.get("clickable") != "true" or node.get("package") != PKG:
        return None
    name = node.get("content-desc", "").split(",")[0].strip()
    if guide:
        if not name.startswith("Kanal "):
            return None
        name = name[6:]
    name = re.sub(r"(?i)\s+(?:FHD|HD|HEVC|SD|UHD|4K|RAW)$", "", name)
    key = name.replace(" ", "").casefold()
    return next((s for s in STATIONS if s.replace(" ", "").casefold() == key), None)


def pick(guide, exclude=()):
    found = {}
    for node in nodes:
        name = station(node, guide)
        if name and name not in exclude:
            if node.get("focused") == "true":
                return name, node
            found[name] = node
    return next(((s, found[s]) for s in STATIONS if s in found), None)


def open_station(choice, guide):
    name, node = choice
    metrics.reset_player()
    if node.get("focused") == "true":
        key("DPAD_CENTER")
    else:
        tap(node)
    sample = {"service": name, "via_guide": guide}
    report.setdefault("streams", []).append(sample)
    sample.update(metrics.measure_player(seconds=32))
    if refresh():
        sample["error"] = reason(None)
        sample["retry_visible"] = "Tekrar aç" in contents()
    seal("result", report)


def navigate():
    metrics.reset_ui()
    for direction in ["RIGHT"] * 5 + ["LEFT"] * 5 + ["RIGHT"] * 3 + ["LEFT"] * 3:
        key("DPAD_" + direction)
        time.sleep(.20)
    time.sleep(.6)
    report["navigation"] = metrics.ui_stats()


def back_to_rail():
    for _ in range(5):
        if refresh():
            if rail_visible():
                return True
            key("BACK")
            time.sleep(.6)
    return False


def timing():
    if not back_to_rail() or target("Hesabım") is None:
        return
    tap(target("Hesabım"), rail=True)
    if not wait_until(lambda: target("Test bilgisi") is not None, 10):
        return
    tap(target("Test bilgisi"))
    if not wait_until(lambda: "Bu cihazdaki süreler" in contents(), 9):
        return
    for label, field in [("Kişisel hat doğrulama", "line_ms"), ("Girişten kataloğa", "catalog_ms"),
                         ("Girişten ilk satıra", "row_ms"), ("Girişten ilk afişe", "art_ms"),
                         ("Canlı yayında ilk kare", "live_ms"), ("Kanal geçişinde ilk kare", "switch_ms")]:
        match = re.search(label + r" · (\d+) ms", contents())
        if match:
            report[field] = int(match[1])
    key("BACK")


def play():
    report["state"] = "ready"
    if not wait_until(rail_visible):
        report["state"] = "lost_rail"
        return
    tap(target("Canlı TV"), rail=True)
    if not wait_until(lambda: target("Tüm kanallar") is not None, 50):
        report["state"] = reason("missing_live")
        return
    if target("Canlı TV") is not None and target("Canlı TV").get("focused") == "true":
        key("DPAD_RIGHT")
        time.sleep(.6)
    navigate()
    if not wait_until(lambda: pick(False), 12):
        report["state"] = reason("no_recognized_station")
        return
    choice = pick(False)
    open_station(choice, False)
    seen = [choice[0]]
    for _ in range(2):
        key("DPAD_DOWN")
        guide = wait_until(lambda: "Şimdi yayında" in contents() and pick(True), 10)
        report["guide_open"] = bool(guide)
        if guide:
            key("DPAD_RIGHT")
            time.sleep(.45)
            if refresh() and pick(True, seen):
                choice = pick(True, seen)
                seen.append(choice[0])
                open_station(choice, True)
                continue
        if not back_to_rail() or not pick(False, seen):
            break
        choice = pick(False, seen)
        seen.append(choice[0])
        open_station(choice, False)
    report["state"] = "sampled"
    timing()


def main():
    command = sys.argv[1]
    try:
        report["phase"] = command
        if command == "prepare":
            return prepare(sys.argv[2])
        if command == "wait":
            state = report["state"] = wait_phone()
            with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                print("state=" + state, file=output)
            return state == "ready" or (state == "expired" and sys.argv[2] != "3")
        play()
        return any(s.get("first_frame_ms") is not None for s in report.get("streams", []))
    except Exception as error:
        report["fault"] = type(error).__name__
        trace = error.__traceback__
        while trace:
            if trace.tb_frame.f_code.co_filename == __file__:
                report["line"] = trace.tb_lineno
            trace = trace.tb_next
        return False
    finally:
        seal("result", report)


if __name__ == "__main__":
    sys.exit(0 if main() else 1)
