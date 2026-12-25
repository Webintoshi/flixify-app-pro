"""Android TV browsing fixture. Video and artwork frames are from Big Buck Bunny (© Blender Foundation)."""
from http.server import ThreadingHTTPServer
from importlib import import_module
import json
from urllib.parse import urlsplit

base = import_module("ui-fixture")
root = "http://10.0.2.2:18788"
base.actions["get_vod_categories"].append({"category_id": "7", "category_name": "TR | Aile"})
base.actions["get_vod_streams"] = [
    {**base.movie, "year": "2008", "stream_icon": f"{root}/poster-0.jpg",
     "backdrop_path": [f"{root}/backdrop.jpg"]},
    *[
        {"stream_id": str(30 + index), "category_id": "7" if index == 39 else "1",
         "name": title, "year": "2008", "container_extension": "mp4",
         "stream_icon": "" if index == 2 else f"{root}/poster-{index % 8}.jpg"}
        for index, title in enumerate(
            ["Ormanın Sabahı", "Bir Sepet Havuç", "Büyük Patika", "Sincapların Planı",
             "Farklı Bir Gün", "Çimenlerin Arasında", "Derenin Kıyısında", "Meşe Ağacının Altında"] +
            [f"Orman Macerası {number}" for number in range(9, 39)] +
            ["Orman ve Aile"], start=1
        )
    ],
]
base.actions["get_series"] = [
    {**base.series, "cover": f"{root}/poster-5.jpg", "backdrop_path": [f"{root}/backdrop.jpg"],
     "plot": "Ormandaki dostların başından geçen kısa hikâyeler.", "releaseDate": "2008-04-10"},
    *[
        {"series_id": str(81 + index), "category_id": "4", "name": title,
         "year": 2008, "cover": f"{root}/poster-{(index + 3) % 8}.jpg"}
        for index, title in enumerate(["İlkbahar Öyküleri", "Yaban Çiçekleri", "Küçük Kaşifler", "Derenin Sesi", "Tepedeki Ev"])
    ],
]
for group, name in [(5, "TR | Haber"), (6, "TR | Spor"), (8, "DE | Ulusal"), (9, "FR | Ulusal"), (10, "TR | Çocuk"), (11, "TR | Belgesel"), (12, "TR | 7/24 Dizi")]:
    base.actions["get_live_categories"].append({"category_id": str(group), "category_name": name})
for index, (group, name, badge) in enumerate([
    (2, "TR | Kanal D HD", "D"), (2, "TR | Star TV FHD", "STAR"),
    (2, "TR | SHOW TV", "SHOW"), (2, "TR | NOW", "NOW"), (2, "TR | TV8", "TV8"),
    (2, "TR | 360", "360"), (2, "TR | A2", "A2"), (2, "TR | TLC", "TLC"), (2, "TR | CNBC-e", "CNBC"),
    (2, "TR | teve2", "T2"), (2, "TR | Kanal 7", "K7"), (2, "TR | Beyaz TV", "B"),
    (2, "TR | DMAX", "DMAX"), (5, "TR | TRT Haber HD", "TRT"), (5, "TR | NTV", "NTV"),
    (6, "TR | TRT Spor", "TRT"), (6, "TR | A Spor", "A"), (8, "DE | Das Erste", "1"),
    (8, "DE | ZDF", "ZDF"), (9, "FR | France 2", "F2"), (10, "TR | TRT Çocuk", "TRT"),
    (11, "TR | TRT Belgesel", "TRT"), (12, "TR | 7/24 Animasyon", "7-24"),
], start=101):
    base.actions["get_live_streams"].append({
        "stream_id": str(index), "category_id": str(group), "name": name, "container_extension": "ts",
        "stream_icon": f"{root}/channel/{badge}.png",
    })
for channel, badge in zip(base.actions["get_live_streams"][:2], ["TRT1", "ATV"]):
    channel["stream_icon"] = f"{root}/channel/{badge}.png"

favorites = set()


class Fixture(base.Fixture):
    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/me/personal-library":
            return self.reply({"favorites": [
                {"kind": kind, "id": id, "source": "personal", "sourceVersion": "fixture"}
                for kind, id in sorted(favorites)
            ]})
        if path.startswith("/movie/demo/demo/"):
            self.path = "/clip.mp4"
        if path.startswith("/live/demo/demo/"):
            self.path = "/live.ts"
        return super().do_GET()

    def favorite(self, add):
        if self.path != "/me/personal-library/favorites":
            return self.send_error(404)
        ref = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["ref"]
        if ref["source"] != "personal" or ref["sourceVersion"] != "fixture":
            return self.send_error(400)
        key = (ref["kind"], ref["id"])
        (favorites.add if add else favorites.discard)(key)
        return self.reply({"ok": True})

    def do_PUT(self):
        return self.favorite(True)

    def do_DELETE(self):
        return self.favorite(False)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 18788), Fixture).serve_forever()
