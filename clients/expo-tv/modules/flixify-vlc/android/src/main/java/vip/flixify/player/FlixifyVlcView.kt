package vip.flixify.player

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.videolan.libvlc.util.VLCVideoLayout

@UnstableApi
class FlixifyVlcView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  val onPlaybackState by EventDispatcher<Map<String, String>>()
  val onFirstData by EventDispatcher<Unit>()
  val onFirstFrame by EventDispatcher<Unit>()
  val onStartup by EventDispatcher<Map<String, Any>>()
  val onRecovered by EventDispatcher<Map<String, Long>>()
  val onProgress by EventDispatcher<Map<String, Any>>()
  private val container = FrameLayout(context)
  private val vlcSurface = VLCVideoLayout(context).apply { visibility = View.GONE }
  private val media3Surface = PlayerView(context).apply {
    useController = false
    isFocusable = false
    descendantFocusability = FOCUS_BLOCK_DESCENDANTS
  }
  private val events = object : VlcPlayback.Listener {
    override fun onState(state: String) {
      val visibleState = if (recoveringSince != null && state == "opening") "reconnecting" else state
      if (visibleState == "error" || visibleState == "expired" || visibleState == "ended") recoveringSince = null
      keepScreenOn = visibleState in setOf("opening", "playing", "reconnecting")
      onPlaybackState(mapOf("state" to visibleState))
    }

    override fun onFirstData() { this@FlixifyVlcView.onFirstData(Unit) }
    override fun onFirstFrame() {
      recoveringSince?.let { onRecovered(SystemClock.elapsedRealtime() - it) }
      recoveringSince = null
      this@FlixifyVlcView.onFirstFrame(Unit)
    }
    override fun onStartup(stages: Map<String, Any>) {
      this@FlixifyVlcView.onStartup(stages)
    }
    override fun onRecovered(elapsedMs: Long) {
      Log.i("FlixifyVlc", "live-recovered elapsedMs=$elapsedMs")
      this@FlixifyVlcView.onRecovered(mapOf("elapsedMs" to elapsedMs))
    }
    override fun onProgress(positionMs: Long, durationMs: Long, seekable: Boolean) {
      this@FlixifyVlcView.onProgress(mapOf("positionMs" to positionMs, "durationMs" to durationMs, "seekable" to seekable))
    }
  }
  private val vlc = VlcPlayback(context, vlcSurface, events)
  private val media3 = Media3Playback(context, media3Surface, events, ::startVlcFallback)

  var streamUri = ""
  var expiresAt = 0L
  var paused = false
  var audioOnly = false
  var volume = 100
  var speed = 1f
  var fillScreen = false
  private var attachedUri: Uri? = null
  private var ticket = 0
  private var media3Active = false
  private var recoveringSince: Long? = null
  private var disposed = false

  init {
    addView(container, LinearLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    container.addView(vlcSurface, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    container.addView(media3Surface, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    container.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
      container.post { updatePlayback() }
    }
  }

  fun updatePlayback() {
    if (!isAttachedToWindow || disposed || container.width == 0 || container.height == 0) return
    if (streamUri.isEmpty() || expiresAt <= 0L) {
      if (attachedUri != null) stop()
      return
    }
    vlc.configure(volume, speed, fillScreen)
    media3.configure(volume, speed, fillScreen)
    val uri = Uri.parse(streamUri)
    if (uri == attachedUri) {
      if (media3Active) media3.setPaused(paused) else vlc.setPaused(paused)
      return
    }
    stop()
    val segments = uri.pathSegments
    if (uri.scheme != "http" || uri.host != "tv.flixify.vip" || uri.port != 8080 ||
        uri.userInfo != null || uri.query != null || uri.fragment != null ||
        segments.size != 4 || segments.first() !in setOf("movie", "live", "series")) {
      events.onState("error")
      return
    }
    attachedUri = uri
    val live = segments.first() == "live"
    media3Active = !audioOnly && Media3Playback.supports(uri)
    showActiveSurface()
    if (!media3Active) {
      vlc.open(uri, live, audioOnly, expiresAt, paused)
      return
    }
    val requestedAt = SystemClock.elapsedRealtime()
    val currentTicket = ticket
    VlcPlayback.afterIdle {
      openWhenSurfaceReady(uri, live, requestedAt, currentTicket)
    }
  }

  private fun openWhenSurfaceReady(uri: Uri, live: Boolean, requestedAt: Long, currentTicket: Int) {
    if (currentTicket != ticket || !media3Active || !isAttachedToWindow) return
    val surface = media3Surface.videoSurfaceView as? SurfaceView
    val ready = surface != null && surface.width > 0 && surface.height > 0 && surface.holder.surface.isValid
    if (ready) {
      Log.i("FlixifyVlc", "Video surface ready after ${SystemClock.elapsedRealtime() - requestedAt} ms")
      media3.open(uri, live, expiresAt, paused, requestedAt)
    } else if (SystemClock.elapsedRealtime() - requestedAt >= 1_500L) {
      Log.w("FlixifyVlc", "Media3 video surface unavailable width=${surface?.width} height=${surface?.height}")
      startVlcFallback(null)
    } else {
      container.postOnAnimation { openWhenSurfaceReady(uri, live, requestedAt, currentTicket) }
    }
  }

  private fun startVlcFallback(stalledAt: Long?) {
    val uri = attachedUri ?: return
    if (!media3Active || disposed || !isAttachedToWindow) return
    media3Active = false
    recoveringSince = stalledAt
    showActiveSurface()
    vlc.open(uri, uri.pathSegments.first() == "live", audioOnly, expiresAt, paused)
  }

  private fun showActiveSurface() {
    val visibility = if (media3Active) View.VISIBLE else View.GONE
    if (media3Surface.visibility != visibility) {
      media3Surface.visibility = visibility
      vlcSurface.visibility = if (media3Active) View.GONE else View.VISIBLE
      measureAndLayout()
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    updatePlayback()
  }

  override fun onDetachedFromWindow() {
    stop()
    super.onDetachedFromWindow()
  }

  fun seekBy(seconds: Int) {
    if (media3Active) media3.seekBy(seconds) else vlc.seekBy(seconds)
  }

  fun tracks() = if (media3Active) media3.tracks() else vlc.tracks()

  fun selectTrack(type: String, id: Int) =
    if (media3Active) media3.selectTrack(type, id) else vlc.selectTrack(type, id)

  fun dispose() {
    disposed = true
    stop()
  }

  private fun stop() {
    ticket++
    attachedUri = null
    recoveringSince = null
    media3Active = false
    media3.close()
    vlc.close()
    keepScreenOn = false
  }
}
