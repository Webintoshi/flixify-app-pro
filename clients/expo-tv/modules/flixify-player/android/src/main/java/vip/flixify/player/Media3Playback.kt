package vip.flixify.player

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

@UnstableApi
internal class Media3Playback(
  private val context: Context,
  private val view: PlayerView,
  private val listener: Listener
) {
  interface Listener {
    fun onState(state: String)
    fun onFirstData()
    fun onFirstFrame()
    fun onStartup(stages: Map<String, Any>)
    fun onRecovered(elapsedMs: Long)
    fun onProgress(positionMs: Long, durationMs: Long, seekable: Boolean)
  }

  companion object {
    private const val TAG = "FlixifyPlayer"
    private const val OPEN_TIMEOUT_MS = 14_000L
    private const val FIRST_FRAME_TIMEOUT_MS = 4_500L
    private const val LIVE_STALL_TIMEOUT_MS = 2_500L
    private const val VOD_NO_DATA_TIMEOUT_MS = 4_500L
    private const val VOD_STALL_TIMEOUT_MS = 8_000L
    private const val STABLE_WINDOW_MS = 25_000L
    private const val TRACK_INDEX_FACTOR = 1_000
    private val isEmulator = Build.HARDWARE in setOf("ranchu", "goldfish", "cuttlefish")
    private val softwareVideoOnEmulator = MediaCodecSelector { mimeType, secure, tunneling ->
      val codecs = MediaCodecSelector.DEFAULT.getDecoderInfos(mimeType, secure, tunneling)
      if (!mimeType.startsWith("video/") || secure || tunneling) {
        codecs
      } else {
        // The guest can advertise the host decoder even when its GPU backend cannot render.
        codecs.sortedBy { codec ->
          when {
            codec.name.startsWith("c2.android.") || codec.name.startsWith("OMX.google.") -> 0
            codec.softwareOnly -> 1
            else -> 2
          }
        }
      }
    }
  }

  private class UntrustedMedia : java.io.IOException("Invalid media origin")

  private class VodSeek(val targetMs: Long, val durationMs: Long, val startedAt: Long, val retry: Boolean) {
    @Volatile var frameSeen = false
  }

  private class Session(val media: MediaItem, request: PlaybackSource, val requestedAt: Long) {
    val live = request.live
    val audioOnly = request.audioOnly
    val expiresAt = request.expiresAt
    var retriedOpen = false
    var audioPositionMs = C.TIME_UNSET
    var audioAdvancing = false
    val firstDataAt = AtomicLong(-1L)
    val lastDataAt = AtomicLong(requestedAt)
    val lastOutputAt = AtomicLong(requestedAt)
    var openAt = -1L
    var trackAt = -1L
    var hasOutput = false
    var startBudgetAt = requestedAt
    var reportedAt = 0L
    var recoveryAt: Long? = null
    var resumedAt: Long? = null
    var watchFrom = requestedAt
    var seekable = false
    var positionMs = 0L
    var seek: VodSeek? = null
  }

  private val clock = Handler(Looper.getMainLooper())
  private var player: ExoPlayer? = null
  private var session: Session? = null
  private var callbacks: Player.Listener? = null
  private var analytics: AnalyticsListener? = null
  private var lastState: String? = null
  private var volume = 1f
  private var speed = 1f

  fun canSwitchChannel() = player != null && session?.live == true

  fun open(request: PlaybackSource, paused: Boolean, requestedAt: Long, initialPositionMs: Long) {
    val live = request.live
    val expiresAt = request.expiresAt
    val reused = player?.takeIf { live && canSwitchChannel() }
    if (reused == null) close() else {
      detachSession()
      reused.stop()
      reused.clearMediaItems()
      Log.i(TAG, "Switching channel on existing Media3 player")
    }
    if (expiresAt <= System.currentTimeMillis()) {
      close()
      state("expired")
      return
    }
    // An HTTP exception can contain the temporary playback URI.
    androidx.media3.common.util.Log.setLogLevel(androidx.media3.common.util.Log.LOG_LEVEL_OFF)
    // Montana returns signed CDN URLs that may have no file extension.
    val mime = when (request.mediaType) {
      "hls" -> MimeTypes.APPLICATION_M3U8
      "mp4" -> MimeTypes.VIDEO_MP4
      "webm" -> MimeTypes.VIDEO_WEBM
      else -> return fail()
    }
    val item = MediaItem.Builder().setUri(request.uri).setMimeType(mime).build()
    val source = Session(item, request, requestedAt)
    session = source
    val exo = reused ?: try {
      val load = DefaultLoadControl.Builder()
        .setBufferDurationsMs(2_500, 16_000, if (live) 550 else 350, 1_000)
        .build()
      val renderers = DefaultRenderersFactory(context).setEnableDecoderFallback(true)
      if (isEmulator) renderers.setMediaCodecSelector(softwareVideoOnEmulator)
      ExoPlayer.Builder(context, renderers)
        .setLoadControl(load)
        .build()
    } catch (failure: RuntimeException) {
      Log.w(TAG, "Media3 init failed: ${failure.javaClass.simpleName}")
      return fail()
    }
    player = exo
    // Keep the displayed frame during VOD re-preparation, never across sessions.
    view.setKeepContentOnPlayerReset(!live)
    // A radio station can carry a static video track. Don't allocate a video
    // decoder for it. Clear both disables and overrides on each channel change.
    exo.trackSelectionParameters = exo.trackSelectionParameters.buildUpon()
      .clearOverrides()
      .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, source.audioOnly)
      .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, source.audioOnly)
      .build()
    view.player = if (source.audioOnly) null else exo
    val metrics = object : AnalyticsListener {
      override fun onAudioPositionAdvancing(eventTime: AnalyticsListener.EventTime, playoutStartSystemTimeMs: Long) {
        if (session === source && source.audioOnly) source.audioAdvancing = true
      }

      override fun onVideoDecoderInitialized(
        eventTime: AnalyticsListener.EventTime,
        decoderName: String,
        initializedTimestampMs: Long,
        initializationDurationMs: Long
      ) {
        if (session === source) Log.i(TAG, "Media3 video decoder=$decoderName")
      }
    }
    analytics = metrics
    exo.addAnalyticsListener(metrics)
    val contentType = if (source.audioOnly) C.AUDIO_CONTENT_TYPE_MUSIC else C.AUDIO_CONTENT_TYPE_MOVIE
    exo.setAudioAttributes(
      AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(contentType).build(),
      true
    )
    exo.setHandleAudioBecomingNoisy(true)
    exo.volume = volume
    if (!source.audioOnly) observeFrames(exo, source)
    if (!source.live) exo.setPlaybackSpeed(speed)
    source.positionMs = if (live) 0L else initialPositionMs
    val events = object : Player.Listener {
      override fun onTracksChanged(tracks: Tracks) {
        val type = if (source.audioOnly) C.TRACK_TYPE_AUDIO else C.TRACK_TYPE_VIDEO
        if (session === source && source.trackAt < 0 && tracks.isTypeSelected(type)) {
          source.trackAt = SystemClock.elapsedRealtime()
        }
      }

      override fun onRenderedFirstFrame() {
        if (session === source && !source.audioOnly) outputReady(exo, source, SystemClock.elapsedRealtime())
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        if (session !== source) return
        if (playbackState == Player.STATE_READY && !source.hasOutput) {
          Log.i(TAG, "Media3 ready bufferedMs=${exo.bufferedPosition}")
        }
        if (playbackState == Player.STATE_ENDED && source.live) {
          scheduleRecovery("live-ended")
        } else {
          publishState(exo, source)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (session === source) publishState(exo, source)
      }

      override fun onPlayerError(error: PlaybackException) {
        if (session !== source) return
        val response = error.cause as? androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
        when {
          generateSequence<Throwable>(error) { it.cause }.any { it is UntrustedMedia } -> fail()
          response?.responseCode == 401 || response?.responseCode == 403 -> fail()
          source.seek != null || error.cause is java.io.IOException || source.hasOutput && source.live ->
            scheduleRecovery("error-${error.errorCode}")
          else -> fail()
        }
      }
      private fun scheduleRecovery(reason: String) {
        // Player calls its error listener just before transitioning to idle.
        val seek = source.seek
        clock.post {
          if (session !== source || source.seek !== seek) return@post
          if (seek != null || exo.playWhenReady) recover(exo, source, reason)
        }
      }
    }
    callbacks = events
    exo.addListener(events)
    exo.playWhenReady = !paused
    source.openAt = SystemClock.elapsedRealtime()
    source.startBudgetAt = source.openAt
    state(if (paused) "paused" else "opening")
    prepare(exo, source, source.positionMs)
    if (session === source) clock.post(tick)
  }

  private fun outputReady(exo: ExoPlayer, source: Session, now: Long) {
    source.lastOutputAt.set(now)
    val since = source.recoveryAt
    if (since != null) {
      source.recoveryAt = null
      source.resumedAt = now
      publishState(exo, source)
      if (source.live && exo.playWhenReady) listener.onRecovered(now - since)
      reportProgress(exo, source)
    } else if (!source.hasOutput) {
      source.hasOutput = true
      publishState(exo, source)
      listener.onFirstFrame()
      reportStartup(source, now)
      reportProgress(exo, source)
    }
  }

  // A radio never has a first video frame. Require a selected audio track,
  // playback clock movement and evidence that audio has reached the sink.
  private fun watchAudio(exo: ExoPlayer, source: Session, now: Long) {
    if (!exo.isPlaying || !exo.currentTracks.isTypeSelected(C.TRACK_TYPE_AUDIO)) return
    val position = exo.currentPosition
    val previous = source.audioPositionMs
    source.audioPositionMs = position
    if (previous == C.TIME_UNSET || previous == position) return
    if (source.audioAdvancing || (exo.audioDecoderCounters?.renderedOutputBufferCount ?: 0) > 0) {
      outputReady(exo, source, now)
    }
  }

  private fun prepare(exo: ExoPlayer, source: Session, positionMs: Long) {
    source.audioAdvancing = false
    source.audioPositionMs = C.TIME_UNSET
    // A new media source restarts live at the current edge, without reusing a stale byte offset.
    val http = DefaultHttpDataSource.Factory()
      .setConnectTimeoutMs(8_000)
      .setReadTimeoutMs(12_000)
      .setTransferListener(firstBytes(source))
    // HLS playlists may contain absolute URLs for renditions, keys and segments.
    // Validate those requests too, before handing them to the network stack.
    val checked = ResolvingDataSource.Factory(http, object : ResolvingDataSource.Resolver {
      override fun resolveDataSpec(dataSpec: DataSpec): DataSpec {
        if (!PlaybackSource.allowedUri(dataSpec.uri)) throw UntrustedMedia()
        return dataSpec
      }
    })
    val next = DefaultMediaSourceFactory(checked).createMediaSource(source.media)
    if (!source.live && positionMs > 0L) exo.setMediaSource(next, positionMs)
    else exo.setMediaSource(next)
    exo.prepare()
  }

  private fun firstBytes(source: Session) = object : TransferListener {
    override fun onTransferInitializing(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
    override fun onTransferStart(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
    override fun onTransferEnd(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
    override fun onBytesTransferred(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {
      if (!isNetwork || bytesTransferred <= 0) return
      val now = SystemClock.elapsedRealtime()
      source.lastDataAt.set(now)
      if (source.firstDataAt.compareAndSet(-1, now)) {
        clock.post { if (session === source) listener.onFirstData() }
      }
    }
  }

  private val tick = object : Runnable {
    override fun run() {
      val source = session ?: return
      val exo = player ?: return
      if (source.expiresAt <= System.currentTimeMillis()) {
        close()
        state("expired")
        return
      }
      val now = SystemClock.elapsedRealtime()
      // A paused seek must still produce a video frame. READY and currentPosition
      // can both advance while a decoder is showing the previous frame.
      val seek = source.seek
      if (seek != null) {
        val timeout = if (seek.retry) VOD_STALL_TIMEOUT_MS else FIRST_FRAME_TIMEOUT_MS
        if (exo.playbackState == Player.STATE_ENDED ||
          seek.frameSeen && exo.playbackState == Player.STATE_READY) {
          source.seek = null
          source.watchFrom = now
          publishState(exo, source)
          reportProgress(exo, source)
          source.reportedAt = now
        } else if (now - seek.startedAt >= timeout) {
          recover(exo, source, "seek-timeout")
        }
        if (session === source) clock.postDelayed(this, if (source.seek == null) 250L else 75L)
        return
      }
      val watching = exo.playWhenReady && exo.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE
      if (!watching) source.watchFrom = now
      if (watching && source.audioOnly) watchAudio(exo, source, now)
      if (watching && !source.hasOutput) {
        val firstData = source.firstDataAt.get()
        if (now - source.startBudgetAt >= OPEN_TIMEOUT_MS ||
          firstData >= 0 && now - maxOf(firstData, source.startBudgetAt) >= FIRST_FRAME_TIMEOUT_MS) {
          Log.w(TAG, "Waiting for display lifecycle=${exo.playbackState} bufferedMs=${exo.bufferedPosition} positionMs=${exo.currentPosition}")
          recover(exo, source, "first-output")
          if (session !== source) return
        }
      }
      if (watching && source.hasOutput && exo.playbackState != Player.STATE_ENDED) {
        val stallMs = now - maxOf(source.watchFrom, source.lastOutputAt.get())
        if (source.recoveryAt != null) {
          val deadline = if (source.live) FIRST_FRAME_TIMEOUT_MS else OPEN_TIMEOUT_MS
          if (now - source.startBudgetAt >= deadline) {
            fail()
            return
          }
        } else if (stallMs >= stallTimeout(exo, source, now)) {
          recover(exo, source, "stall")
          if (session !== source) return
        }
      }
      if (source.hasOutput && source.recoveryAt == null && now - source.reportedAt >= 500) {
        reportProgress(exo, source)
        source.reportedAt = now
      }
      clock.postDelayed(this, 250)
    }
  }

  // A seekable movie with an empty buffer and a silent connection can resume
  // sooner. Keep the longer decoder budget when media is still arriving.
  private fun stallTimeout(exo: ExoPlayer, source: Session, now: Long): Long = when {
    source.live -> LIVE_STALL_TIMEOUT_MS
    source.seekable && exo.playbackState == Player.STATE_BUFFERING &&
      now - source.lastDataAt.get() >= VOD_NO_DATA_TIMEOUT_MS -> VOD_NO_DATA_TIMEOUT_MS
    else -> VOD_STALL_TIMEOUT_MS
  }

  private fun fail() {
    close()
    state("error")
  }

  private fun recover(exo: ExoPlayer, source: Session, reason: String) {
    if (session !== source || (!exo.playWhenReady && source.seek == null)) return
    if (source.expiresAt <= System.currentTimeMillis()) {
      close()
      state("expired")
      return
    }
    val now = SystemClock.elapsedRealtime()
    val seek = source.seek
    if (seek != null) {
      if (seek.retry) return fail()
      // Reopen once at the actual user target, not the (possibly moving) audio clock.
      val retry = VodSeek(seek.targetMs, seek.durationMs, now, true)
      source.seek = retry
      Log.i(TAG, "retry engine=media3 reason=$reason live=false")
      exo.stop()
      observeFrames(exo, source, retry)
      prepare(exo, source, retry.targetMs)
      return
    }
    if (!source.hasOutput) {
      if (source.retriedOpen) return fail()
      source.retriedOpen = true
      source.startBudgetAt = now
      Log.i(TAG, "retry engine=media3 reason=$reason live=${source.live} opening=true")
      exo.stop()
      prepare(exo, source, source.positionMs)
      return
    }
    val since = source.recoveryAt ?: maxOf(source.lastOutputAt.get(), source.watchFrom)
    // A proven stream gets one fresh connection. Don't loop on a broken source.
    if (source.recoveryAt != null || source.resumedAt?.let { now - it < STABLE_WINDOW_MS } == true) return fail()
    if (!source.live && !source.seekable && !exo.isCurrentMediaItemSeekable) {
      fail()
      return
    }
    val position = if (source.live) 0L else exo.currentPosition.takeIf { it > 0L } ?: source.positionMs
    source.recoveryAt = since
    source.startBudgetAt = now
    state(if (source.live) "reconnecting" else "buffering")
    Log.i(TAG, "retry engine=media3 reason=$reason live=${source.live} afterMs=${now - since}")
    exo.stop()
    prepare(exo, source, position)
  }

  fun setPaused(paused: Boolean) {
    val exo = player ?: return
    val source = session ?: return
    val shouldPlay = !paused
    if (exo.playWhenReady == shouldPlay) return
    if (shouldPlay) {
      val now = SystemClock.elapsedRealtime()
      source.startBudgetAt = now
      source.watchFrom = now
      if (source.recoveryAt != null) source.recoveryAt = now
    }
    exo.playWhenReady = shouldPlay
    // Freeze the exact position for the first seek following a remote pause.
    if (paused && source.hasOutput && source.seek == null) reportProgress(exo, source)
    if (shouldPlay && (source.live && exo.playbackState == Player.STATE_ENDED ||
      exo.playbackState == Player.STATE_IDLE && exo.playerError != null)) {
      recover(exo, source, "resume")
      return
    }
    publishState(exo, source)
  }

  private fun publishState(exo: ExoPlayer, source: Session) {
    state(when {
      exo.playbackState == Player.STATE_ENDED && !source.live -> "ended"
      !exo.playWhenReady -> "paused"
      source.recoveryAt != null && source.live -> "reconnecting"
      source.seek != null || source.recoveryAt != null ||
        source.hasOutput && exo.playbackState == Player.STATE_BUFFERING -> "buffering"
      source.hasOutput -> "playing"
      else -> "opening"
    })
  }

  private fun state(value: String) {
    if (value != lastState) {
      lastState = value
      listener.onState(value)
    }
  }

  private fun reportStartup(source: Session, now: Long) {
    val open = source.openAt - source.requestedAt
    val data = source.firstDataAt.get().takeIf { it >= 0 }?.minus(source.requestedAt) ?: -1
    val track = source.trackAt.takeIf { it >= 0 }?.minus(source.requestedAt) ?: -1
    val frame = now - source.requestedAt
    val output = if (source.audioOnly) "audio" else "surface"
    val retries = if (source.retriedOpen) 1 else 0
    Log.i(TAG, "startup decoder=media3 output=$output attempts=$retries openMs=$open dataMs=$data trackMs=$track decodeMs=-1 outputMs=$frame frameMs=$frame")
    listener.onStartup(mapOf(
      "decoder" to "media3", "openMs" to open, "dataMs" to data, "trackMs" to track,
      "decodeMs" to -1L, "outputMs" to frame, "frameMs" to frame
    ))
  }

  private fun reportProgress(exo: ExoPlayer, source: Session) {
    val duration = exo.duration
    if (!source.live && duration > 0) {
      source.positionMs = exo.currentPosition.coerceIn(0L, duration)
      source.seekable = exo.isCurrentMediaItemSeekable
      listener.onProgress(source.positionMs, duration, source.seekable)
    }
  }

  fun seekableDuration(): Long {
    val source = session ?: return 0L
    val exo = player ?: return 0L
    if (source.live || !source.hasOutput || source.recoveryAt != null ||
      source.expiresAt <= System.currentTimeMillis()) return 0L
    source.seek?.let { return it.durationMs }
    return if (exo.isCurrentMediaItemSeekable) exo.duration.coerceAtLeast(0L) else 0L
  }

  private fun observeFrames(exo: ExoPlayer, source: Session, seek: VodSeek? = null) {
    // The renderer runs on the playback thread. Each command gets its own
    // acknowledgement object so an old callback cannot complete a newer seek.
    exo.setVideoFrameMetadataListener { presentationUs, _, _, _ ->
      source.lastOutputAt.set(SystemClock.elapsedRealtime())
      if (seek != null && !seek.frameSeen &&
        presentationUs / 1_000L in (seek.targetMs - 1_500L)..(seek.targetMs + 1_500L)) {
        seek.frameSeen = true
      }
    }
  }

  fun seekTo(positionMs: Long): Boolean {
    val exo = player ?: return false
    val source = session ?: return false
    val duration = seekableDuration()
    if (positionMs !in 0L until duration) return false
    if ((source.seek?.targetMs ?: exo.currentPosition) == positionMs) return true
    val now = SystemClock.elapsedRealtime()
    val seek = VodSeek(positionMs, duration, now, false)
    source.seek = seek
    source.watchFrom = now
    source.positionMs = positionMs
    observeFrames(exo, source, seek)
    exo.seekTo(positionMs)
    publishState(exo, source)
    listener.onProgress(positionMs, duration, true)
    return true
  }

  fun seekBy(seconds: Int) {
    val exo = player ?: return
    val duration = seekableDuration()
    if (duration <= 0L) return
    val from = session?.seek?.targetMs ?: exo.currentPosition
    seekTo((from + seconds.coerceIn(-30, 30) * 1_000L).coerceIn(0L, duration - 1L))
  }

  fun configure(level: Int, rate: Float, fill: Boolean) {
    val newVolume = level.coerceIn(0, 100) / 100f
    val newSpeed = rate.takeIf { it in 0.5f..2f } ?: 1f
    val resize = if (fill) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT
    if (newVolume != volume) player?.volume = newVolume
    if (newSpeed != speed && session?.live == false) player?.setPlaybackSpeed(newSpeed)
    if (view.resizeMode != resize) view.resizeMode = resize
    volume = newVolume
    speed = newSpeed
  }

  fun tracks(): Map<String, Any> {
    val groups = player?.currentTracks?.groups.orEmpty()
    val audio = mutableListOf<Map<String, Any>>()
    val subtitles = mutableListOf<Map<String, Any>>()
    var audioId = -1
    var subtitleId = -1
    groups.forEachIndexed { groupIndex, group ->
      val destination = when (group.type) {
        C.TRACK_TYPE_AUDIO -> audio
        C.TRACK_TYPE_TEXT -> subtitles
        else -> return@forEachIndexed
      }
      for (index in 0 until group.length) {
        if (!group.isTrackSupported(index)) continue
        val id = groupIndex * TRACK_INDEX_FACTOR + index
        val format = group.getTrackFormat(index)
        val language = format.language?.takeUnless { it.isBlank() || it == "und" }
        val name = format.label?.takeUnless(String::isBlank)
          ?: language?.let { Locale.forLanguageTag(it).getDisplayLanguage(Locale.forLanguageTag("tr")) }
          ?: "Parça ${destination.size + 1}"
        destination.add(mapOf("id" to id, "name" to name))
        if (group.isTrackSelected(index)) {
          if (group.type == C.TRACK_TYPE_AUDIO) audioId = id else subtitleId = id
        }
      }
    }
    return mapOf("audio" to audio, "subtitles" to subtitles, "audioId" to audioId, "subtitleId" to subtitleId)
  }

  fun selectTrack(type: String, id: Int): Boolean {
    val exo = player ?: return false
    val trackType = when (type) {
      "audio" -> C.TRACK_TYPE_AUDIO
      "subtitles" -> C.TRACK_TYPE_TEXT
      else -> return false
    }
    val selection = exo.trackSelectionParameters.buildUpon().clearOverridesOfType(trackType)
    if (id == -1 && trackType == C.TRACK_TYPE_TEXT) {
      selection.setTrackTypeDisabled(trackType, true)
    } else {
      if (id < 0) return false
      val group = exo.currentTracks.groups.getOrNull(id / TRACK_INDEX_FACTOR) ?: return false
      val index = id % TRACK_INDEX_FACTOR
      if (group.type != trackType || index >= group.length || !group.isTrackSupported(index)) return false
      selection.setTrackTypeDisabled(trackType, false)
        .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, index))
    }
    exo.trackSelectionParameters = selection.build()
    Log.i(TAG, "track type=$type id=$id")
    return true
  }

  private fun detachSession() {
    session = null
    lastState = null
    clock.removeCallbacks(tick)
    callbacks?.let { player?.removeListener(it) }
    callbacks = null
    analytics?.let { player?.removeAnalyticsListener(it) }
    analytics = null
  }

  fun close() {
    detachSession()
    val exo = player ?: return
    player = null
    view.setKeepContentOnPlayerReset(false)
    view.player = null
    exo.release()
  }
}
