package vip.flixify.player

import android.content.Context
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import android.view.SurfaceView
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

@UnstableApi
class FlixifyPlayerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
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
  private val media3Surface = PlayerView(context).apply {
    useController = false
    isFocusable = false
    descendantFocusability = FOCUS_BLOCK_DESCENDANTS
  }
  private val events = object : Media3Playback.Listener {
    override fun onState(state: String) {
      if (state == "error" || state == "expired" || state == "ended") clearPreviews()
      keepScreenOn = state in setOf("opening", "playing", "reconnecting", "buffering")
      onPlaybackState(mapOf("state" to state, "measurementId" to activeMeasurement))
    }

    override fun onFirstData() { this@FlixifyPlayerView.onFirstData(mapOf("measurementId" to activeMeasurement)) }
    override fun onFirstFrame() {
      this@FlixifyPlayerView.onFirstFrame(mapOf("measurementId" to activeMeasurement))
    }
    override fun onStartup(stages: Map<String, Any>) {
      this@FlixifyPlayerView.onStartup(stages + ("measurementId" to activeMeasurement))
    }
    override fun onRecovered(elapsedMs: Long) {
      Log.i("FlixifyPlayer", "live-recovered elapsedMs=$elapsedMs")
      this@FlixifyPlayerView.onRecovered(mapOf("elapsedMs" to elapsedMs, "measurementId" to activeMeasurement))
    }
    override fun onProgress(positionMs: Long, durationMs: Long, seekable: Boolean) {
      this@FlixifyPlayerView.onProgress(mapOf("positionMs" to positionMs, "durationMs" to durationMs,
        "seekable" to seekable, "measurementId" to activeMeasurement))
    }
  }
  private val media3 = Media3Playback(context, media3Surface, events)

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
  private var disposed = false

  init {
    addView(container, LinearLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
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
    media3.configure(volume, speed, fillScreen)
    val source = PlaybackSource(Uri.parse(streamUri), mediaType, live, audioOnly, expiresAt)
    if (source == attachedSource && measurementId == activeMeasurement) {
      media3.setPaused(paused)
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
    if (source.live && media3.canSwitchChannel() && (source.audioOnly || validSurface())) {
      ticket++
      attachedSource = source
      media3.open(source, paused, requestedAt, 0L)
      return
    }
    stop()
    attachedSource = source
    if (source.audioOnly) {
      media3.open(source, paused, requestedAt, 0L)
    } else {
      openWhenSurfaceReady(source, requestedAt, ticket)
    }
  }

  private fun validSurface(): Boolean {
    val surface = media3Surface.videoSurfaceView as? SurfaceView
    return surface != null && surface.width > 0 && surface.height > 0 && surface.holder.surface.isValid
  }

  private fun openWhenSurfaceReady(source: PlaybackSource, requestedAt: Long, currentTicket: Int) {
    if (currentTicket != ticket || disposed || !isAttachedToWindow) return
    if (validSurface()) {
      Log.i("FlixifyPlayer", "Video surface ready after ${SystemClock.elapsedRealtime() - requestedAt} ms")
      media3.open(source, paused, requestedAt, initialPositionMs)
    } else if (SystemClock.elapsedRealtime() - requestedAt >= 4_500L) {
      Log.w("FlixifyPlayer", "Media3 video surface unavailable")
      events.onState("error")
    } else {
      container.postOnAnimation { openWhenSurfaceReady(source, requestedAt, currentTicket) }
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

  fun seekBy(seconds: Int) = media3.seekBy(seconds)

  private fun seekableDuration(id: Double): Long {
    val source = attachedSource ?: return 0L
    if (disposed || !isAttachedToWindow || source.audioOnly || source.live ||
        id != activeMeasurement || id != measurementId || streamUri != source.uri.toString() ||
        !source.isCurrent()) return 0L
    return media3.seekableDuration()
  }

  fun requestPreview(positionMs: Double, id: Double, requestId: Double) {
    if (id != activeMeasurement || !positionMs.isFinite() || !requestId.isFinite()) return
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
    return media3.seekTo(target)
  }

  fun tracks() = media3.tracks()

  fun selectTrack(type: String, id: Int) = media3.selectTrack(type, id)

  fun dispose() {
    disposed = true
    stop()
  }

  private fun stop() {
    clearPreviews()
    ticket++
    attachedSource = null
    media3.close()
    keepScreenOn = false
  }
}
