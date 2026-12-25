package vip.flixify.player

import android.content.Context
import android.net.Uri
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
  private val listener: VlcPlayback.Listener,
  private val fallback: (stalledAt: Long?) -> Unit
) {
  companion object {
    private const val TAG = "FlixifyVlc"
    private const val OPEN_TIMEOUT_MS = 14_000L
    private const val FIRST_FRAME_TIMEOUT_MS = 4_500L
    private const val LIVE_STALL_TIMEOUT_MS = 8_000L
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

    fun supports(uri: Uri): Boolean = when (uri.lastPathSegment?.substringAfterLast('.', "")?.lowercase(Locale.ROOT)) {
      "mp4", "m4v", "mkv", "mov", "webm", "ts", "m3u8" -> true
      else -> false
    }
  }

  private class Session(val live: Boolean, val expiresAt: Long, val requestedAt: Long) {
    val firstDataAt = AtomicLong(-1L)
    val lastFrameAt = AtomicLong(requestedAt)
    var openAt = -1L
    var trackAt = -1L
    var hasFrame = false
    var startBudgetAt = requestedAt
    var reportedAt = 0L
  }

  private val clock = Handler(Looper.getMainLooper())
  private var player: ExoPlayer? = null
  private var session: Session? = null
  private var lastState: String? = null
  private var volume = 1f
  private var speed = 1f

  fun open(uri: Uri, live: Boolean, expiresAt: Long, paused: Boolean, requestedAt: Long) {
    close()
    if (expiresAt <= System.currentTimeMillis()) {
      state("expired")
      return
    }
    // An HTTP exception can contain the temporary playback URI.
    androidx.media3.common.util.Log.setLogLevel(androidx.media3.common.util.Log.LOG_LEVEL_OFF)
    val source = Session(live, expiresAt, requestedAt)
    session = source
    val http = DefaultHttpDataSource.Factory()
      .setConnectTimeoutMs(8_000)
      .setReadTimeoutMs(12_000)
      .setTransferListener(firstBytes(source))
    val load = DefaultLoadControl.Builder()
      .setBufferDurationsMs(2_500, 16_000, if (live) 550 else 350, 1_000)
      .build()
    val exo = try {
      val renderers = DefaultRenderersFactory(context).setEnableDecoderFallback(true)
      if (isEmulator) renderers.setMediaCodecSelector(softwareVideoOnEmulator)
      ExoPlayer.Builder(context, renderers)
        .setMediaSourceFactory(DefaultMediaSourceFactory(http))
        .setLoadControl(load)
        .build()
    } catch (failure: RuntimeException) {
      switchToVlc("init-${failure.javaClass.simpleName}")
      return
    }
    player = exo
    view.player = exo
    exo.addAnalyticsListener(object : AnalyticsListener {
      override fun onVideoDecoderInitialized(
        eventTime: AnalyticsListener.EventTime,
        decoderName: String,
        initializedTimestampMs: Long,
        initializationDurationMs: Long
      ) {
        if (session === source) Log.i(TAG, "Media3 video decoder=$decoderName")
      }
    })
    exo.setAudioAttributes(
      AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
      true
    )
    exo.setHandleAudioBecomingNoisy(true)
    exo.volume = volume
    exo.setVideoFrameMetadataListener { _, _, _, _ -> source.lastFrameAt.set(SystemClock.elapsedRealtime()) }
    if (!source.live) exo.setPlaybackSpeed(speed)
    exo.addListener(object : Player.Listener {
      override fun onTracksChanged(tracks: Tracks) {
        if (session === source && source.trackAt < 0 &&
          tracks.groups.any { it.type == C.TRACK_TYPE_VIDEO && it.isSelected }) {
          source.trackAt = SystemClock.elapsedRealtime()
        }
      }

      override fun onRenderedFirstFrame() {
        if (session !== source || source.hasFrame) return
        val now = SystemClock.elapsedRealtime()
        source.hasFrame = true
        source.lastFrameAt.set(now)
        publishState(exo, source)
        listener.onFirstFrame()
        reportStartup(source, now)
        reportProgress(exo, source)
      }

      override fun onPlaybackStateChanged(playbackState: Int) {
        if (session !== source) return
        if (playbackState == Player.STATE_READY && !source.hasFrame) {
          Log.i(TAG, "Media3 ready bufferedMs=${exo.bufferedPosition}")
        }
        if (playbackState == Player.STATE_ENDED && source.live) {
          switchToVlc("live-ended", source.lastFrameAt.get().takeIf { source.hasFrame })
        } else {
          publishState(exo, source)
        }
      }

      override fun onIsPlayingChanged(isPlaying: Boolean) {
        if (session === source) publishState(exo, source)
      }

      override fun onPlayerError(error: PlaybackException) {
        if (session !== source) return
        if (!source.hasFrame || source.live) {
          switchToVlc("error-${error.errorCode}", source.lastFrameAt.get().takeIf { source.live && source.hasFrame })
        } else {
          close()
          state("error")
        }
      }
    })
    val media = MediaItem.Builder().setUri(uri)
    if (uri.lastPathSegment?.endsWith(".m3u8", ignoreCase = true) == true) {
      media.setMimeType(MimeTypes.APPLICATION_M3U8)
    }
    exo.setMediaItem(media.build())
    exo.playWhenReady = !paused
    source.openAt = SystemClock.elapsedRealtime()
    source.startBudgetAt = source.openAt
    state(if (paused) "paused" else "opening")
    exo.prepare()
    clock.post(tick)
  }

  private fun firstBytes(source: Session) = object : TransferListener {
    override fun onTransferInitializing(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
    override fun onTransferStart(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
    override fun onTransferEnd(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
    override fun onBytesTransferred(dataSource: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {
      if (isNetwork && bytesTransferred > 0 && source.firstDataAt.compareAndSet(-1, SystemClock.elapsedRealtime())) {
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
      if (exo.playWhenReady && !source.hasFrame) {
        val firstData = source.firstDataAt.get()
        if (now - source.startBudgetAt >= OPEN_TIMEOUT_MS ||
          firstData >= 0 && now - maxOf(firstData, source.startBudgetAt) >= FIRST_FRAME_TIMEOUT_MS) {
          Log.w(TAG, "Waiting for display lifecycle=${exo.playbackState} bufferedMs=${exo.bufferedPosition} positionMs=${exo.currentPosition}")
          switchToVlc("first-frame")
          return
        }
      }
      val lastFrameAt = source.lastFrameAt.get()
      if (exo.playWhenReady && source.live && source.hasFrame && now - lastFrameAt >= LIVE_STALL_TIMEOUT_MS) {
        switchToVlc("live-stall", lastFrameAt)
        return
      }
      if (source.hasFrame && now - source.reportedAt >= 750) {
        reportProgress(exo, source)
        source.reportedAt = now
      }
      clock.postDelayed(this, 250)
    }
  }

  private fun switchToVlc(reason: String, stalledAt: Long? = null) {
    Log.i(TAG, "fallback engine=media3 reason=$reason")
    close()
    fallback(stalledAt)
  }

  fun setPaused(paused: Boolean) {
    val exo = player ?: return
    val source = session ?: return
    val shouldPlay = !paused
    if (exo.playWhenReady == shouldPlay) return
    if (shouldPlay) {
      val now = SystemClock.elapsedRealtime()
      source.startBudgetAt = now
      source.lastFrameAt.set(now)
    }
    exo.playWhenReady = shouldPlay
    publishState(exo, source)
  }

  private fun publishState(exo: ExoPlayer, source: Session) {
    state(when {
      exo.playbackState == Player.STATE_ENDED -> "ended"
      !exo.playWhenReady -> "paused"
      source.hasFrame -> "playing"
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
    Log.i(TAG, "startup decoder=media3 output=surface attempts=0 openMs=$open dataMs=$data trackMs=$track decodeMs=-1 outputMs=$frame frameMs=$frame")
    listener.onStartup(mapOf(
      "decoder" to "media3", "openMs" to open, "dataMs" to data, "trackMs" to track,
      "decodeMs" to -1L, "outputMs" to frame, "frameMs" to frame
    ))
  }

  private fun reportProgress(exo: ExoPlayer, source: Session) {
    val duration = exo.duration
    if (!source.live && duration > 0) {
      listener.onProgress(exo.currentPosition.coerceIn(0, duration), duration, exo.isCurrentMediaItemSeekable)
    }
  }

  fun seekBy(seconds: Int) {
    val exo = player ?: return
    if (session?.live != false || !exo.isCurrentMediaItemSeekable) return
    val end = exo.duration.takeIf { it > 0 } ?: Long.MAX_VALUE
    exo.seekTo((exo.currentPosition + seconds.coerceIn(-30, 30) * 1_000L).coerceIn(0L, end))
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

  fun close() {
    session = null
    lastState = null
    clock.removeCallbacks(tick)
    val exo = player ?: return
    player = null
    view.player = null
    exo.release()
  }
}
