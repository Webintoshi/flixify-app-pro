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
  val onPlaybackState by EventDispatcher<Map<String, Any>>()
  val onFirstData by EventDispatcher<Map<String, Any>>()
  val onFirstFrame by EventDispatcher<Map<String, Any>>()
  val onStartup by EventDispatcher<Map<String, Any>>()
  val onRecovered by EventDispatcher<Map<String, Any>>()
  val onProgress by EventDispatcher<Map<String, Any>>()
  val onPreview by EventDispatcher<Map<String, Any>>()
  private var previews: ScenePreview? = null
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
      if (visibleState == "error" || visibleState == "expired" || visibleState == "ended") {
        recoveringSince = null
        clearPreviews()
      }
      keepScreenOn = visibleState in setOf("opening", "playing", "reconnecting", "buffering")
      onPlaybackState(mapOf("state" to visibleState, "measurementId" to activeMeasurement))
    }

    override fun onFirstData() { this@FlixifyVlcView.onFirstData(mapOf("measurementId" to activeMeasurement)) }
    override fun onFirstFrame() {
      recoveringSince?.let { onRecovered(SystemClock.elapsedRealtime() - it) }
      recoveringSince = null
      this@FlixifyVlcView.onFirstFrame(mapOf("measurementId" to activeMeasurement))
    }
    override fun onStartup(stages: Map<String, Any>) {
      this@FlixifyVlcView.onStartup(stages + ("measurementId" to activeMeasurement))
    }
    override fun onRecovered(elapsedMs: Long) {
      Log.i("FlixifyVlc", "live-recovered elapsedMs=$elapsedMs")
      this@FlixifyVlcView.onRecovered(mapOf("elapsedMs" to elapsedMs, "measurementId" to activeMeasurement))
    }
    override fun onProgress(positionMs: Long, durationMs: Long, seekable: Boolean) {
      this@FlixifyVlcView.onProgress(mapOf("positionMs" to positionMs, "durationMs" to durationMs,
        "seekable" to seekable, "measurementId" to activeMeasurement))
    }
  }
  private val vlc = VlcPlayback(context, vlcSurface, events)
  private val media3 = Media3Playback(context, media3Surface, events, ::startVlcFallback)

  var streamUri = ""
  var mediaType = ""
  var live = false
  var measurementId = 0.0
  var initialPositionMs = 0L
  private var activeMeasurement = 0.0
  var expiresAt = 0L
  var paused = false
  var audioOnly = false
  var volume = 100
  var speed = 1f
  var fillScreen = false
  private var attachedSource: PlaybackSource? = null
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
      if (attachedSource != null) stop()
      return
    }
    vlc.configure(volume, speed, fillScreen)
    media3.configure(volume, speed, fillScreen)
    val source = PlaybackSource(Uri.parse(streamUri), mediaType, live, audioOnly, expiresAt)
    if (source == attachedSource && measurementId == activeMeasurement) {
      if (media3Active) media3.setPaused(paused) else vlc.setPaused(paused)
      return
    }
    activeMeasurement = measurementId
    if (!source.isValid() || !source.isCurrent()) {
      stop()
      events.onState(if (source.isCurrent()) "error" else "expired")
      return
    }
    // Every channel is separately authorized. A new CDN or ticket need not
    // tear down the existing video surface and hardware decoder.
    val requestedAt = SystemClock.elapsedRealtime()
    if (source.live && !source.audioOnly && media3Active &&
        media3.canSwitchChannel() && validSurface()) {
      ticket++
      attachedSource = source
      media3.open(source, paused, requestedAt, 0L)
      return
    }
    stop()
    attachedSource = source
    media3Active = !source.audioOnly
    showActiveSurface()
    if (!media3Active) {
      vlc.open(source, paused, initialPositionMs)
      return
    }
    val currentTicket = ticket
    VlcPlayback.afterIdle {
      openWhenSurfaceReady(source, requestedAt, currentTicket)
    }
  }

  private fun validSurface(): Boolean {
    val surface = media3Surface.videoSurfaceView as? SurfaceView
    return surface != null && surface.width > 0 && surface.height > 0 && surface.holder.surface.isValid
  }

  private fun openWhenSurfaceReady(source: PlaybackSource, requestedAt: Long, currentTicket: Int) {
    if (currentTicket != ticket || !media3Active || !isAttachedToWindow) return
    if (validSurface()) {
      Log.i("FlixifyVlc", "Video surface ready after ${SystemClock.elapsedRealtime() - requestedAt} ms")
      media3.open(source, paused, requestedAt, initialPositionMs)
    } else if (SystemClock.elapsedRealtime() - requestedAt >= 1_500L) {
      Log.w("FlixifyVlc", "Media3 video surface unavailable")
      startVlcFallback(null)
    } else {
      container.postOnAnimation { openWhenSurfaceReady(source, requestedAt, currentTicket) }
    }
  }

  private fun startVlcFallback(stalledAt: Long?) {
    val source = attachedSource ?: return
    if (!media3Active || disposed || !isAttachedToWindow) return
    clearPreviews()
    media3Active = false
    recoveringSince = stalledAt
    showActiveSurface()
    vlc.open(source, paused, initialPositionMs)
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

  private fun seekableDuration(id: Double): Long {
    val source = attachedSource ?: return 0L
    if (disposed || !isAttachedToWindow || source.audioOnly || source.live ||
        id != activeMeasurement || id != measurementId || streamUri != source.uri.toString() ||
        !source.isCurrent()) return 0L
    return if (media3Active) media3.seekableDuration() else vlc.seekableDuration()
  }

  fun requestPreview(positionMs: Double, id: Double, requestId: Double) {
    if (id != activeMeasurement || !positionMs.isFinite() || !requestId.isFinite()) return
    cancelPreview()
    val source = attachedSource ?: return
    val duration = seekableDuration(id)
    if (duration <= 0L) return
    val target = positionMs.toLong().coerceIn(0L, duration - 1L)
    fun send(image: String) {
      if (attachedSource === source && seekableDuration(id) > 0L) {
        onPreview(mapOf("measurementId" to id, "requestId" to requestId,
          "positionMs" to target, "image" to image))
      }
    }
    if (source.mediaType == "hls") {
      send("")
      return
    }
    val session = previews ?: ScenePreview(source.uri).also { previews = it }
    session.request(target, source.expiresAt, ::send)
  }

  fun cancelPreview() {
    previews?.cancel()
  }

  private fun clearPreviews() {
    cancelPreview()
    previews = null
  }

  fun seekTo(positionMs: Double, id: Double): Boolean {
    if (!positionMs.isFinite()) return false
    val duration = seekableDuration(id)
    if (duration <= 0L) return false
    cancelPreview()
    val target = positionMs.toLong().coerceIn(0L, duration - 1L)
    return if (media3Active) media3.seekTo(target) else vlc.seekTo(target)
  }

  fun tracks() = if (media3Active) media3.tracks() else vlc.tracks()

  fun selectTrack(type: String, id: Int) =
    if (media3Active) media3.selectTrack(type, id) else vlc.selectTrack(type, id)

  fun dispose() {
    disposed = true
    stop()
  }

  private fun stop() {
    clearPreviews()
    ticket++
    attachedSource = null
    recoveringSince = null
    media3Active = false
    media3.close()
    vlc.close()
    keepScreenOn = false
  }
}
