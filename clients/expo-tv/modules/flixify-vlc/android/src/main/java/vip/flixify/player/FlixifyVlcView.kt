package vip.flixify.player

import android.content.Context
import android.net.Uri
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.util.VLCVideoLayout

class FlixifyVlcView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  val onPlaybackState by EventDispatcher<Map<String, String>>()
  val onFirstFrame by EventDispatcher<Unit>()
  private val surface = VLCVideoLayout(context)
  private var engine: LibVLC? = null
  private var player: MediaPlayer? = null
  private var media: Media? = null
  private var source: Uri? = null
  private var paused = false
  private var disposed = false
  private var reportedFrame = false

  init { addView(surface, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)) }

  private val frameCheck = object : Runnable {
    override fun run() {
      if (disposed || player == null || reportedFrame) return
      if ((media?.stats?.displayedPictures ?: 0) > 0) {
        reportedFrame = true
        onFirstFrame(Unit)
      } else if (!paused) postDelayed(this, 120)
    }
  }

  fun setSource(value: String) {
    val next = Uri.parse(value)
    if (next == source) return
    releasePlayer()
    source = null
    if (next.scheme != "http" || next.host != "tv.flixify.vip" || next.port != 8080 ||
        next.userInfo != null || next.query != null || next.fragment != null ||
        next.pathSegments.size != 4 || next.pathSegments.first() !in setOf("movie", "live", "series")) {
      state("error")
      return
    }
    source = next
    startIfReady()
  }

  override fun onAttachedToWindow() { super.onAttachedToWindow(); startIfReady() }
  override fun onDetachedFromWindow() { releasePlayer(); super.onDetachedFromWindow() }

  private fun state(value: String) { onPlaybackState(mapOf("state" to value)) }

  private fun startIfReady() {
    val uri = source ?: return
    if (!isAttachedToWindow || disposed || player != null) return
    try {
      val lib = LibVLC(context.applicationContext, arrayListOf("--quiet", "--stats"))
      engine = lib
      val current = MediaPlayer(lib)
      player = current
      current.attachViews(surface, null, true, false)
      val input = Media(lib, uri)
      media = input
      input.setHWDecoderEnabled(true, false)
      current.media = input
      current.setEventListener { event ->
        if (player !== current || disposed) return@setEventListener
        when (event.type) {
          MediaPlayer.Event.Playing -> {
            state("playing"); keepScreenOn = true
            removeCallbacks(frameCheck); post(frameCheck)
          }
          MediaPlayer.Event.Paused -> { state("paused"); keepScreenOn = false }
          MediaPlayer.Event.EndReached -> { state("ended"); keepScreenOn = false; removeCallbacks(frameCheck) }
          MediaPlayer.Event.EncounteredError -> { state("error"); keepScreenOn = false; removeCallbacks(frameCheck) }
        }
      }
      if (!paused) current.play()
    } catch (e: RuntimeException) {
      releasePlayer()
      state("error")
    }
  }

  fun setPaused(value: Boolean) {
    if (paused == value) return
    paused = value
    if (value) player?.pause() else player?.play()
  }

  fun seekBy(seconds: Int) {
    val current = player ?: return
    if (!current.isSeekable) return
    val end = current.length.takeIf { it > 0 } ?: Long.MAX_VALUE
    current.setTime((current.time + seconds.coerceIn(-30, 30) * 1000L).coerceIn(0L, end))
  }

  private fun releasePlayer() {
    removeCallbacks(frameCheck)
    val current = player
    player = null
    current?.setEventListener(null)
    current?.stop()
    current?.detachViews()
    current?.release()
    media?.release(); media = null
    engine?.release(); engine = null
    reportedFrame = false
    keepScreenOn = false
  }

  fun dispose() { disposed = true; releasePlayer(); source = null }
}
