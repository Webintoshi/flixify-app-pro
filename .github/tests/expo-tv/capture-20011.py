"""Point an isolated screenshot build at the local QA catalog and streams."""
import json
from pathlib import Path


def replace(path, before, after):
    file = Path(path)
    contents = file.read_text()
    if contents.count(before) != 1:
        raise ValueError(f"Expected one fixture hook in {path}")
    file.write_text(contents.replace(before, after))


path = Path("app.json")
config = json.loads(path.read_text())
config["expo"]["name"] = "Flixify TV UI Fixture"
config["expo"]["android"]["package"] = "vip.flixify.tv.expo.fixture20011"
path.write_text(json.dumps(config, indent=2))
replace("plugins/tv.cjs", ">tv.flixify.vip<", ">10.0.2.2<")
replace(
    "modules/flixify-vlc/android/src/main/java/vip/flixify/player/FlixifyVlcView.kt",
    'uri.host != "tv.flixify.vip" || uri.port != 8080',
    'uri.host != "10.0.2.2" || uri.port != 18788',
)
replace("src/catalog.mjs", "return [origin,item.kind", "return ['http://10.0.2.2:18788',item.kind")
replace(
    "src/network.js",
    "return request('https://api.flixify.vip'+path",
    "return request('http://10.0.2.2:18788'+path",
)
replace(
    "src/network.js",
    "return request(origin+'/player_api.php?'",
    "return request('http://10.0.2.2:18788/player_api.php?'",
)
replace("src/catalog.mjs", "art.startsWith(origin + '/')", "art.startsWith('http://10.0.2.2:18788/')")
