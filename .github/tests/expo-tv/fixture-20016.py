"""The 20015 catalog extended with a series containing actual alternate tracks."""
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
import base64
from pathlib import Path
import time
from urllib.parse import parse_qs, urlsplit

catalog = import_module("fixture-20015")
playback = import_module("http-fixture").PlaybackFixture
catalog.base.actions["get_series_info"]["episodes"] = {
    "1": [
        {"id": "5", "title": "İkinci Bölüm", "episode_num": 2, "container_extension": "mkv"},
        {"id": "4", "title": "İlk Bölüm", "episode_num": 1, "container_extension": "mkv"},
    ],
    "2": [{"id": "6", "title": "Yeni Sezon", "episode_num": 1, "container_extension": "mkv"}],
}
check_locales = os.environ.get("TV_CHECK_LOCALIZED_CATALOG") == "1"
if check_locales:
    actions = catalog.base.actions
    movies = actions["get_vod_streams"]
    movies[0].update({"tmdb_id": "1001", "audio_language": "tur"})
    movies.append({**movies[0], "stream_id": "139", "name": "Waldhase [DE]", "audio_language": "deu"})
    series = actions["get_series"]
    series[0].update({"tmdb": "1002", "audio_language": "tur"})
    actions["get_series_categories"].append({"category_id": "13", "category_name": "DE | Netflix Serien"})
    series.insert(0, {**series[0], "series_id": "3", "category_id": "13",
                      "name": "Waldtagebuch [DE]", "audio_language": "deu"})
    catalog.favorites.update({("movie", "139"), ("series", "3")})


# Synthetic programme data for the isolated Google TV test, never sent to a provider.
live_paths = {f"/live/demo/demo/{row['stream_id']}.ts" for row in catalog.base.actions["get_live_streams"]}


def schedule(stream):
    titles = {"2": "Orman Günlüğü", "101": "Büyük Macera", "112": "Günün Hikâyesi", "113": "Doğanın İzinde"}
    if stream not in titles:
        return {"epg_listings": []}
    start = int(time.time()) - 1400
    programs = []
    for index, name in enumerate([titles[stream], "Sincapların Planı", "Yeni Bir Gün"]):
        programs.append({"title": base64.b64encode(name.encode()).decode(),
                         "start_timestamp": start + index * 3600, "stop_timestamp": start + (index + 1) * 3600,
                         "cover": catalog.root + ("/live-scene.jpg" if stream == "2" else "/backdrop.jpg")})
    return {"epg_listings": programs}


def live_chunks(payload):
    # This single-program FFmpeg fixture is VBR. Pace packets by the transport
    # stream clock (90 kHz PCR base), not the average bytes per second.
    start = 0
    first = None
    due = 0
    for offset in range(0, len(payload), 188):
        if not (payload[offset+3] & 0x20 and payload[offset+4] >= 7 and payload[offset+5] & 0x10):
            continue
        clock = int.from_bytes(payload[offset+6:offset+11], "big") >> 7
        if first is None:
            first = clock
        else:
            yield due, payload[start:offset]
            start = offset
        due = (clock - first) / 90000
    if first is None:
        raise ValueError("Test stream lacks a program clock")
    yield due, payload[start:]


class Fixture(catalog.Fixture):
    hold_movie = False

    def do_POST(self):
        if self.path == "/freeze/next-movie":
            with self.request_lock:
                Fixture.hold_movie = True
            self.send_response(204)
            self.end_headers()
            return
        if self.path == "/freeze/live.ts":
            return playback.do_POST(self)
        return super().do_POST()

    def do_GET(self):
        target = urlsplit(self.path)
        path = target.path
        if check_locales and path == "/player_api.php":
            query = parse_qs(target.query)
            if query.get("action") == ["get_series_info"]:
                requested = query.get("series_id")
                if requested != ["4"]:
                    return self.send_error(404)
                self.log_message("Opened Turkish series variant")
        if path == "/player_api.php" and parse_qs(target.query).get("action") == ["get_short_epg"]:
            return self.reply(schedule(parse_qs(target.query).get("stream_id", [""])[0]))
        if path in live_paths:
            self.log_message("Selected fixture channel %s", path.split("/")[-1])
            return self.test_live()
        if path == "/movie/demo/demo/1.mp4":
            with self.request_lock:
                hold, Fixture.hold_movie = Fixture.hold_movie, False
            if hold:
                payload = Path("clip.mp4").read_bytes()
                end = payload.index(b"mdat") + 4 + int(Path("partial-bytes").read_text())
                assert 0 < end < len(payload)
                self.send_response(200)
                self.send_header("Content-Type", "video/mp4")
                self.send_header("Content-Length", str(len(payload)))
                self.send_header("Accept-Ranges", "bytes")
                self.end_headers()
                self.wfile.write(payload[:end])
                self.wfile.flush()
                self.log_message("Fixture froze movie after %d bytes", end)
                time.sleep(25)
                return
            self.log_message("Movie opened at %s", self.headers.get("Range", "start"))
        if path.startswith("/series/demo/demo/") and path.endswith(".mkv"):
            self.log_message("Requested episode %s", path.rsplit("/", 1)[-1])
            self.path = "/episode.mkv"
        return super().do_GET()

    def test_live(self):
        path = "/live.ts"
        with self.request_lock:
            count = self.live_requests.get(path, 0) + 1
            self.live_requests[path] = count
        self.log_message("Live stream opened, request %d", count)
        self.send_response(200)
        self.send_header("Content-Type", "video/mp2t")
        self.end_headers()
        payload = Path("live.ts").read_bytes()
        # Give the decoder half a second of headroom, then follow wall time.
        origin = time.monotonic() - 0.5
        try:
            for due, chunk in live_chunks(payload):
                delay = origin + due - time.monotonic()
                if delay > 0:
                    time.sleep(delay)
                with self.request_lock:
                    frozen = self.frozen_requests.get(path) == count
                if frozen:
                    time.sleep(35)
                    return
                self.wfile.write(chunk)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            return


ThreadingHTTPServer(("127.0.0.1", 18788), Fixture).serve_forever()
