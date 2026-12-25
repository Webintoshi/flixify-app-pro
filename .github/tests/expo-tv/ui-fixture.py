"""Local fixtures for the normal App entry point. No real sessions or provider data."""
import base64
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from importlib import import_module
import json
from urllib.parse import parse_qs, urlsplit

from io import BytesIO
import qrcode


def expiry(seconds):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat()


session = {"accessToken": "fixture-access", "refreshToken": "fixture-refresh", "user": {"id": "fixture"}}
poster = "http://10.0.2.2:18788/poster.jpg"
movie = {"stream_id": "1", "category_id": "1", "name": "Big Buck Bunny",
         "container_extension": "mp4", "stream_icon": poster,
         "plot": "Ormanda yaşayan bir tavşanın kısa animasyon filmi."}
series = {"series_id": "4", "category_id": "4", "name": "Orman Günlüğü", "cover": poster}
actions = {
    "get_vod_categories": [{"category_id": "1", "category_name": "TR | Animasyon"}],
    "get_vod_streams": [movie],
    "get_series_categories": [{"category_id": "4", "category_name": "Animasyon"}],
    "get_series": [series],
    "get_series_info": {"episodes": {"1": [{"id": "4", "title": "İlk Bölüm", "container_extension": "mp4"}]}},
    "get_live_categories": [{"category_id": "2", "category_name": "TR | Ulusal"}],
    "get_live_streams": [
        {"stream_id": "2", "category_id": "2", "name": "TR | TRT 1 HD", "container_extension": "ts"},
        {"stream_id": "3", "category_id": "2", "name": "TR | ATV HD", "container_extension": "ts"},
    ],
}


class Fixture(import_module("http-fixture").PlaybackFixture):
    def log_request(self, code="-", size="-"):
        self.log_message("%s %s %s", self.command, urlsplit(self.path).path, code)

    def reply(self, value):
        payload = json.dumps(value).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", len(payload))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if self.headers.get("Content-Length"):
            self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == "/auth/device/start":
            qr = BytesIO()
            qrcode.make("https://flixify.vip/cihaz?code=ABCD-EFGH").save(qr, format="PNG")
            self.reply({"requestId": "12345678-1234-1234-1234-123456789abc", "deviceSecret": "s" * 43,
                        "userCode": "ABCD-EFGH", "verificationUri": "https://flixify.vip/cihaz",
                        "verificationUriComplete": "https://flixify.vip/cihaz?code=ABCD-EFGH",
                        "expiresInSeconds": 180, "expiresAt": expiry(180), "intervalSeconds": 2,
                        "qrPngBase64": base64.b64encode(qr.getvalue()).decode()})
        elif self.path == "/auth/device/token":
            self.reply({"status": "pending"})
        elif self.path == "/auth/email/request":
            self.reply({"challengeId": "fixture-challenge", "challengeSecret": "fixture-proof"})
        elif self.path == "/auth/email/verify":
            self.reply({"session": session})
        elif self.path in ("/auth/device/ack", "/auth/device/cancel"):
            self.reply({})
        else:
            self.send_error(404)

    def do_GET(self):
        path = urlsplit(self.path)
        if path.path == "/me":
            self.reply({"user": {"id": "fixture", "email": "tv-test@example.invalid", "status": "active",
                                 "hasAssignedLink": True, "hasActiveSubscription": True,
                                 "activePackage": {"title": "Test paketi", "endsAt": expiry(86_400)}}})
        elif path.path == "/me/provider-session":
            self.reply({"accountId": "fixture", "providerOrigin": "http://tv.flixify.vip:8080", "username": "demo",
                        "password": "demo", "sourceVersion": "fixture", "expiresAt": expiry(900),
                        "moviePolicy": "general-audience-only"})
        elif path.path == "/player_api.php":
            action = parse_qs(path.query).get("action", [""])[0]
            self.reply(actions.get(action, []))
        elif path.path in ("/movie/demo/demo/1.mp4", "/series/demo/demo/4.mp4"):
            self.path = "/clip.mp4"
            super().do_GET()
        elif path.path in ("/live/demo/demo/2.ts", "/live/demo/demo/3.ts"):
            self.path = "/live.ts"
            super().do_GET()
        else:
            super().do_GET()


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 18788), Fixture).serve_forever()
