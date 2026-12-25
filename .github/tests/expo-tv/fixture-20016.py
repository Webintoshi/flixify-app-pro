"""The 20015 catalog extended with a series containing actual alternate tracks."""
from http.server import ThreadingHTTPServer
from importlib import import_module
import os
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


class Fixture(catalog.Fixture):
    def do_POST(self):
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
        if path in ("/live/demo/demo/2.ts", "/live/demo/demo/101.ts"):
            return self.test_live()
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
        batch = max(1, len(payload) // (75 * 8 * 188)) * 188
        prefix = 188 * 256
        try:
            self.wfile.write(payload[:prefix])
            for offset in range(prefix, len(payload), batch):
                with self.request_lock:
                    frozen = self.frozen_requests.get(path) == count
                if frozen:
                    time.sleep(35)
                    return
                self.wfile.write(payload[offset:offset + batch])
                self.wfile.flush()
                time.sleep(0.125)
        except (BrokenPipeError, ConnectionResetError):
            return


ThreadingHTTPServer(("127.0.0.1", 18788), Fixture).serve_forever()
