"""Inject timing probes into only the isolated Google TV build."""
from pathlib import Path
import sys


def inject(filename, before, after):
    path = Path(filename)
    text = path.read_text()
    if text.count(before) != 1:
        raise ValueError(f"Unexpected probe location in {filename}")
    path.write_text(text.replace(before, after))


timer = "  const elapsed = Math.round(performance.now() - selection.startedAt);"
inject("src/timing.js", timer, timer + "\n  console.info('TV fixture first frame', selection.kind, elapsed);")

if "--first-frame-only" in sys.argv:
    raise SystemExit(0)

account = "export default function Account({load, logout, close}) {"
inject("src/Account.jsx", account, account + """
  useEffect(() => { require("../benchmark-catalog.mjs").benchmark().catch(e => console.error(e.message)); }, []);""")
# Save the timestamps of video frames actually submitted for rendering. Require
# the separate first-frame notification too, not just a changed player position.
native = "modules/flixify-vlc/android/src/main/java/vip/flixify/player/Media3Playback.kt"
inject(native, "val lastFrameAt = AtomicLong(requestedAt)", """val lastFrameAt = AtomicLong(requestedAt)
    val frameMs = AtomicLong(-1)
    val firstAfterRetry = AtomicLong(-1)
    @Volatile var probing = false""")
inject(native, "{ _, _, _, _ -> source.lastFrameAt.set(SystemClock.elapsedRealtime()) }", """{ pts, _, _, _ ->
      source.lastFrameAt.set(SystemClock.elapsedRealtime())
      source.frameMs.set(pts / 1000)
      if (source.probing) source.firstAfterRetry.compareAndSet(-1, pts / 1000)
    }""")
inject(native, "source.recoveryAt = since", """if (!source.live) {
      Log.i(TAG, "fixture hold ptsMs=${source.frameMs.get()} targetMs=$position")
      source.firstAfterRetry.set(-1)
      source.probing = true
    }
    source.recoveryAt = since""")
inject(native, "source.resumedAt = now", """source.resumedAt = now
          if (source.probing) {
            source.probing = false
            Log.i(TAG, "fixture resumed ptsMs=${source.firstAfterRetry.get()} elapsedMs=${now - since}")
          }""")
