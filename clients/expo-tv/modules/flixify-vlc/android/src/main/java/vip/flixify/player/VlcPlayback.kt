package vip.flixify.player

import android.content.Context
import android.media.MediaCodecList
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import java.util.concurrent.Executors
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import org.videolan.libvlc.util.VLCVideoLayout

/**
 * The owner calls this on the UI thread. Decoder creation and shutdown are serialized
 * off that thread, so a replacement never starts before the previous connection closes.
 */
class VlcPlayback(
  context: Context,
  private val surface: VLCVideoLayout,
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

  private class Input(val player: MediaPlayer, val media: Media, val hardware: Boolean) {
    var videoOutAt: Long? = null

    fun release() {
      try { player.stop() } finally {
        try { player.release() } finally { media.release() }
      }
    }
  }

  private class VodSeek(val targetMs: Long, val durationMs: Long, val retry: Boolean) {
    var before: Int? = null
  }

  companion object {
    private const val TAG = "FlixifyVlc"
    private const val MAX_RETRIES = 2
    private const val START_TIMEOUT_MS = 12_000L
    private const val VOD_DECODER_TIMEOUT_MS = 1_800L
    private const val LIVE_DECODER_TIMEOUT_MS = 4_000L
    private const val STALL_TIMEOUT_MS = 8_000L
    private const val SEEK_TIMEOUT_MS = 4_500L
    private const val STABLE_WINDOW_MS = 25_000L
    private val decoderQueue = Executors.newSingleThreadExecutor()
    private val emulator = Build.HARDWARE in setOf("ranchu", "goldfish", "cuttlefish")
    // Accessed only on decoderQueue. The native engine is reused between titles.
    private var engine: LibVLC? = null
    private val useHardware by lazy {
      if (emulator) false
      else if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) true
      else try {
        MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { codec ->
          !codec.isEncoder && codec.isHardwareAccelerated && codec.supportedTypes.any { it.startsWith("video/") }
        }
      } catch (_: RuntimeException) {
        true
      }
    }

    private fun engineFor(context: Context): LibVLC {
      return engine ?: LibVLC(context, arrayListOf("--quiet", "--stats")).also { engine = it }
    }

    @JvmStatic
    fun warmUp(context: Context) {
      val application = context.applicationContext
      decoderQueue.execute {
        try {
          useHardware
          engineFor(application)
        }
        catch (failure: RuntimeException) { Log.e(TAG, "Playback engine initialization failed: ${failure.javaClass.simpleName}") }
        catch (failure: LinkageError) { Log.e(TAG, "Playback engine library failed to load: ${failure.javaClass.simpleName}") }
      }
    }

    fun afterIdle(action: () -> Unit) {
      decoderQueue.execute { Handler(Looper.getMainLooper()).post(action) }
    }
  }

  private val application = context.applicationContext
  private val clock = Handler(Looper.getMainLooper())
  private var source: PlaybackSource? = null
  private var active: Input? = null
  @Volatile private var generation = 0
  private var attempts = 0
  private var paused = false
  private var hasOutput = false
  private var waitingForResumeFrame = false
  private var playbackStarted = false
  private var dataReceived = false
  private var openedAt = 0L
  private var attachedAt = 0L
  private var firstDataAt: Long? = null
  private var decodedAt: Long? = null
  private var inputDataAt: Long? = null
  private var forceSoftware = false
  private var lastCounter = 0
  private var lastProgressAt = 0L
  private var stableSince = 0L
  private var recoveryStartedAt: Long? = null
  private var videoTrackAt: Long? = null
  private var reportedProgressAt = 0L
  private var pendingRetry: Runnable? = null
  private var reconnecting = false
  private var volume = 100
  private var speed = 1f
  private var fillScreen = false

  private var resumeMs = 0L
  private var seeking: VodSeek? = null
  private val seekTimeout = Runnable { seeking?.let { retrySeek(it) } }

  internal fun open(request: PlaybackSource, paused: Boolean, initialPositionMs: Long) {
    close()
    this.paused = paused
    resumeMs = if (request.live) 0L else initialPositionMs
    source = request
    attempts = 0
    playbackStarted = false
    dataReceived = false
    openedAt = SystemClock.elapsedRealtime()
    firstDataAt = null
    forceSoftware = false
    start()
  }

  private fun start() {
    val request = source ?: return
    if (!request.isCurrent()) {
      fail("expired")
      return
    }
    val ticket = ++generation
    hasOutput = false
    waitingForResumeFrame = false
    lastCounter = 0
    stableSince = 0L
    videoTrackAt = null
    inputDataAt = null
    decodedAt = null
    reportedProgressAt = 0L
    if (attempts == 0) listener.onState("opening")
    val preferSoftware = forceSoftware
    val retrying = attempts > 0
    decoderQueue.execute {
      if (ticket != generation) return@execute
      val input = try {
        createInput(request, useHardware && !preferSoftware && !request.audioOnly, retrying)
      } catch (failure: RuntimeException) {
        reportInitializationFailure(ticket, failure)
        return@execute
      } catch (failure: LinkageError) {
        reportInitializationFailure(ticket, failure)
        return@execute
      }
      clock.post {
        if (ticket != generation) {
          releaseOnWorker(input)
        } else if (!request.isCurrent()) {
          releaseOnWorker(input)
          fail("expired")
        } else {
          attach(input)
        }
      }
    }
  }

  private fun createInput(request: PlaybackSource, hardware: Boolean, retrying: Boolean): Input {
    val lib = engineFor(application)
    val media = Media(lib, request.uri)
    try {
      val cacheMs = if (request.live) 900 else if (retrying) 1_000 else 650
      media.addOption(":network-caching=$cacheMs")
      media.addOption(":live-caching=$cacheMs")
      media.addOption(":file-caching=300")
      media.addOption(":http-reconnect")
      media.setHWDecoderEnabled(hardware, false)
      return Input(MediaPlayer(media), media, hardware)
    } catch (failure: Throwable) {
      media.release()
      throw failure
    }
  }

  private fun reportInitializationFailure(ticket: Int, failure: Throwable) {
    Log.e(TAG, "Cannot create player: ${failure.javaClass.simpleName}")
    clock.post { if (ticket == generation) fail("error") }
  }

  private fun attach(input: Input) {
    active = input
    try {
      input.player.setEventListener { event ->
        if (active !== input) return@setEventListener
        when (event.type) {
          MediaPlayer.Event.Playing -> {
            applySettings(input.player)
            if (seeking == null) {
              if (paused) input.player.pause()
              else if (hasOutput && !waitingForResumeFrame) listener.onState("playing")
            }
          }
          MediaPlayer.Event.Paused -> {
            if (paused && seeking == null) listener.onState("paused")
            else input.player.play() // A rapid resume may arrive before VLC completes the pause.
          }
          MediaPlayer.Event.ESAdded -> if (event.esChangedType == IMedia.Track.Type.Video && videoTrackAt == null) {
            videoTrackAt = SystemClock.elapsedRealtime()
          }
          MediaPlayer.Event.Vout -> if (event.voutCount > 0 && input.videoOutAt == null) {
            input.videoOutAt = SystemClock.elapsedRealtime()
          }
          MediaPlayer.Event.TimeChanged -> if (paused && hasOutput && seeking == null) reportProgress(input.player)
          MediaPlayer.Event.EndReached -> recover("ended")
          MediaPlayer.Event.EncounteredError -> recover("error", "engine")
        }
      }
      input.player.attachViews(surface, null, true, false)
      attachedAt = SystemClock.elapsedRealtime()
      lastProgressAt = attachedAt
      val decoder = if (input.hardware) "mediacodec" else "vlc"
      val live = source?.live == true
      Log.i(TAG, "open decoder=$decoder output=surface attempt=$attempts live=$live")
      if (!paused || seeking != null) {
        if (seeking != null) input.player.setVolume(0)
        input.player.play()
        clock.post(tick)
      }
    } catch (failure: RuntimeException) {
      Log.e(TAG, "Cannot attach video: ${failure.javaClass.simpleName}")
      fail("error")
    }
  }

  private val tick = object : Runnable {
    override fun run() {
      val input = active ?: return
      val request = source ?: return
      if (paused && seeking == null) return
      if (!request.isCurrent()) {
        fail("expired")
        return
      }
      val now = SystemClock.elapsedRealtime()
      val stats = input.media.stats
      val bytes = maxOf(stats?.readBytes ?: 0, stats?.demuxReadBytes ?: 0)
      if (bytes > 0 && inputDataAt == null) {
        inputDataAt = now
        if (!dataReceived) {
          dataReceived = true
          firstDataAt = now
          listener.onFirstData()
        }
      }
      if ((stats?.decodedVideo ?: 0) > 0 && decodedAt == null) decodedAt = now
      val counter = if (request.audioOnly) stats?.playedAbuffers ?: 0 else stats?.displayedPictures ?: 0
      val duration = if (request.live) 0L else input.player.length
      if (!request.live && resumeMs > 0L && input.player.isSeekable && duration > 0L) {
        beginSeek(resumeMs.coerceAtMost(duration - 1L), duration)
      }
      val seek = seeking
      if (seek != null) {
        val baseline = seek.before
        if (baseline == null) {
          if (input.player.isSeekable && duration > 0L) applySeek(input, seek)
          if (active === input) clock.postDelayed(this, 50L)
          return
        }
        val time = input.player.time
        // VLC updates its clock ahead of the decoder. Only a new displayed
        // picture near the latest target can release a pending paused seek.
        if (counter <= baseline || time < 0L ||
          time !in (seek.targetMs - 1_500L)..(seek.targetMs + 1_500L)) {
          clock.postDelayed(this, 50L)
          return
        }
        clock.removeCallbacks(seekTimeout)
        seeking = null
        if (paused) input.player.pause() else input.player.setVolume(volume)
        lastCounter = 0
        waitingForResumeFrame = true
        reportedProgressAt = 0L
      }
      if (counter > 0 && counter != lastCounter) {
        if (stableSince == 0L || now - lastProgressAt > 2_000L) stableSince = now
        lastProgressAt = now
        lastCounter = counter
        if (!hasOutput || waitingForResumeFrame) {
          hasOutput = true
          waitingForResumeFrame = false
          listener.onState(if (paused) "paused" else "playing")
          recoveryStartedAt?.let { listener.onRecovered(now - it) }
          recoveryStartedAt = null
        }
        if (!playbackStarted) {
          playbackStarted = true
          if (!request.audioOnly) {
            listener.onFirstFrame()
            reportStartup(input, now)
          }
        }
        if (now - stableSince >= STABLE_WINDOW_MS) attempts = 0
      } else if (!hasOutput) {
        val reason = startupFailure(input, request, now)
        if (reason != null) {
          recover("error", reason)
          return
        }
      } else if (now - lastProgressAt >= STALL_TIMEOUT_MS) {
        if (!request.live && !request.audioOnly && attempts == 0 &&
          input.player.isSeekable && duration > 0L && input.player.time in 0L until duration) {
          retrySeek(VodSeek(input.player.time, duration, false))
        } else {
          recover("error")
        }
        return
      }
      if (!request.live && hasOutput && now - reportedProgressAt >= 1_000L) {
        reportProgress(input.player)
        reportedProgressAt = now
      }
      if (!paused && active === input) clock.postDelayed(this, if (hasOutput) 250L else 50L)
    }
  }

  private fun startupFailure(input: Input, request: PlaybackSource, now: Long): String? {
    val bytesAt = inputDataAt
    val trackAt = videoTrackAt
    if (input.hardware && decodedAt == null && bytesAt != null && trackAt != null) {
      val decoderBudget = if (request.live) LIVE_DECODER_TIMEOUT_MS else VOD_DECODER_TIMEOUT_MS
      if (now - maxOf(bytesAt, trackAt, lastProgressAt) >= decoderBudget) return "decoder"
    }
    return if (now - lastProgressAt >= START_TIMEOUT_MS) "timeout" else null
  }

  private fun reportStartup(input: Input, now: Long) {
    val decoder = if (input.hardware) "mediacodec" else "vlc"
    val open = attachedAt - openedAt
    val data = firstDataAt?.minus(openedAt) ?: -1L
    val track = videoTrackAt?.minus(openedAt) ?: -1L
    val decode = decodedAt?.minus(openedAt) ?: -1L
    val videoOut = input.videoOutAt?.minus(openedAt) ?: -1L
    val frame = now - openedAt
    Log.i(TAG, "startup decoder=$decoder output=surface attempts=$attempts openMs=$open dataMs=$data trackMs=$track decodeMs=$decode outputMs=$videoOut frameMs=$frame")
    listener.onStartup(mapOf(
      "decoder" to decoder, "openMs" to open, "dataMs" to data, "trackMs" to track,
      "decodeMs" to decode, "outputMs" to videoOut, "frameMs" to frame
    ))
  }

  private fun reportProgress(player: MediaPlayer) {
    val duration = player.length
    if (duration > 0) listener.onProgress(player.time.coerceIn(0, duration), duration, player.isSeekable)
  }

  private fun recover(terminalState: String, reason: String = "stall") {
    val request = source ?: return
    if (reconnecting) return
    val seek = seeking
    if (seek != null && (terminalState == "error" || seek.targetMs < seek.durationMs - 1_500L)) {
      return retrySeek(seek)
    }
    val useSoftware = terminalState == "error" && !hasOutput && active?.hardware == true &&
      videoTrackAt != null && (reason != "timeout" || inputDataAt != null)
    val retryVod = terminalState == "error" && !playbackStarted && attempts == 0 && (inputDataAt != null || useSoftware)
    if (!hasOutput && terminalState == "error") {
      val elapsed = SystemClock.elapsedRealtime() - openedAt
      val data = firstDataAt?.minus(openedAt)
      val track = videoTrackAt?.minus(openedAt)
      val decode = decodedAt?.minus(openedAt)
      Log.w(TAG, "opening failure reason=$reason elapsedMs=$elapsed dataMs=$data trackMs=$track decodeMs=$decode")
    }
    if ((!request.live && !retryVod) || !request.isCurrent() || attempts >= MAX_RETRIES) {
      fail(if (!request.isCurrent()) "expired" else terminalState)
      return
    }
    if (request.live && hasOutput && !paused) recoveryStartedAt = lastProgressAt
    if (useSoftware) forceSoftware = true
    Log.i(TAG, "retry reason=$reason software=$useSoftware attempt=$attempts")
    releaseInput()
    reconnecting = true
    listener.onState(if (paused) "paused" else if (request.live && playbackStarted) "reconnecting" else "opening")
    if (!paused) retryWhenPlaying()
  }

  private fun retryWhenPlaying() {
    val restart = Runnable {
      pendingRetry = null
      if (!paused && source != null && reconnecting) {
        reconnecting = false
        attempts++
        start()
      }
    }
    pendingRetry = restart
    clock.postDelayed(restart, if (attempts == 0 && forceSoftware && !playbackStarted) 0L else if (attempts == 0) 350L else 1_200L)
  }

  fun setPaused(value: Boolean) {
    if (value == paused) return
    paused = value
    if (seeking != null) {
      listener.onState(if (paused) "paused" else "buffering")
      return
    }
    clock.removeCallbacks(tick)
    if (value) {
      pendingRetry?.let(clock::removeCallbacks)
      pendingRetry = null
      waitingForResumeFrame = false
      stableSince = 0L
      recoveryStartedAt = null
      active?.player?.pause()
      listener.onState("paused")
    } else {
      val input = active
      if (input != null) {
        lastProgressAt = SystemClock.elapsedRealtime()
        waitingForResumeFrame = hasOutput
        if (source?.live == false) input.player.setVolume(volume)
        input.player.play()
        clock.post(tick)
      } else if (reconnecting && pendingRetry == null) {
        retryWhenPlaying()
      }
    }
  }

  fun seekableDuration(): Long {
    val request = source ?: return 0L
    if (request.live || request.audioOnly || !request.isCurrent()) return 0L
    seeking?.let { return it.durationMs }
    val player = active?.player ?: return 0L
    if (!hasOutput || !player.isSeekable) return 0L
    return player.length.coerceAtLeast(0L)
  }

  private fun beginSeek(target: Long, duration: Long, retry: Boolean = false): VodSeek {
    resumeMs = 0L
    val seek = VodSeek(target, duration, retry)
    seeking = seek
    stableSince = 0L
    clock.removeCallbacks(seekTimeout)
    // Also bound the worker queue / fresh input startup, before tick can run.
    clock.postDelayed(seekTimeout, if (retry) STALL_TIMEOUT_MS else SEEK_TIMEOUT_MS)
    listener.onState(if (paused) "paused" else "buffering")
    listener.onProgress(target, duration, true)
    return seek
  }

  private fun applySeek(input: Input, seek: VodSeek) {
    val player = input.player
    seek.before = input.media.stats?.displayedPictures ?: 0
    lastProgressAt = SystemClock.elapsedRealtime()
    // Some VLC outputs do not step a paused decoder on setTime. Drive it
    // silently until the target picture, then pause before restoring audio.
    player.setVolume(0)
    player.setTime(seek.targetMs)
    if (paused && !player.isPlaying) player.play()
  }

  private fun retrySeek(seek: VodSeek) {
    val request = source ?: return
    if (!request.isCurrent()) return fail("expired")
    if (seek.retry) return fail("error")
    if (active?.hardware == true) forceSoftware = true
    releaseInput()
    attempts++
    beginSeek(seek.targetMs, seek.durationMs, retry = true)
    start()
  }

  fun seekTo(positionMs: Long): Boolean {
    val duration = seekableDuration()
    if (positionMs !in 0L until duration) return false
    val input = active
    if ((seeking?.targetMs ?: input?.player?.time) == positionMs) return true
    val seek = beginSeek(positionMs, duration)
    if (input != null) {
      if (input.player.isSeekable && input.player.length > 0L) applySeek(input, seek)
      clock.removeCallbacks(tick)
      clock.post(tick)
    }
    return true
  }

  fun seekBy(seconds: Int) {
    val duration = seekableDuration()
    if (duration <= 0L) return
    val from = seeking?.targetMs ?: active?.player?.time ?: return
    seekTo((from + seconds.coerceIn(-30, 30) * 1_000L).coerceIn(0L, duration - 1L))
  }

  fun configure(level: Int, rate: Float, fill: Boolean) {
    val boundedLevel = level.coerceIn(0, 100)
    val boundedRate = rate.takeIf { it in 0.5f..2f } ?: 1f
    val player = active?.player
    if (volume != boundedLevel && seeking == null) player?.setVolume(boundedLevel)
    if (speed != boundedRate && source?.live == false) player?.setRate(boundedRate)
    if (fillScreen != fill) player?.setVideoScale(scale(fill))
    volume = boundedLevel
    speed = boundedRate
    fillScreen = fill
  }

  private fun scale(fill: Boolean) =
    if (fill) MediaPlayer.ScaleType.SURFACE_FIT_SCREEN else MediaPlayer.ScaleType.SURFACE_BEST_FIT

  private fun applySettings(player: MediaPlayer) {
    if (seeking != null) player.setVolume(0)
    else if (volume != 100) player.setVolume(volume)
    if (source?.live == false && speed != 1f) player.rate = speed
    if (fillScreen) player.videoScale = scale(true)
  }

  fun tracks(): Map<String, Any> {
    val player = active?.player
    fun options(tracks: Array<MediaPlayer.TrackDescription>?): List<Map<String, Any>> =
      tracks.orEmpty().filter { it.id >= 0 }.map { mapOf("id" to it.id, "name" to (it.name ?: "")) }
    return mapOf(
      "audio" to options(player?.audioTracks),
      "subtitles" to options(player?.spuTracks),
      "audioId" to (player?.audioTrack ?: -1),
      "subtitleId" to (player?.spuTrack ?: -1)
    )
  }

  fun selectTrack(type: String, id: Int): Boolean {
    val player = active?.player ?: return false
    val accepted = when (type) {
      "audio" -> id >= 0 && player.audioTracks?.any { it.id == id } == true && player.setAudioTrack(id)
      "subtitles" -> (id == -1 || player.spuTracks?.any { it.id == id } == true) && player.setSpuTrack(id)
      else -> false
    }
    if (accepted) Log.i(TAG, "track type=$type id=$id")
    return accepted
  }

  private fun releaseInput() {
    clock.removeCallbacks(tick)
    val input = active ?: return
    active = null
    input.player.setEventListener(null)
    try { input.player.detachViews() }
    catch (failure: RuntimeException) { Log.w(TAG, "Cannot detach video: ${failure.javaClass.simpleName}") }
    finally { releaseOnWorker(input) }
  }

  private fun releaseOnWorker(input: Input) {
    decoderQueue.execute {
      try { input.release() }
      catch (failure: RuntimeException) { Log.w(TAG, "Cannot release decoder: ${failure.javaClass.simpleName}") }
    }
  }

  private fun fail(state: String) {
    close()
    listener.onState(state)
  }

  fun close() {
    generation++
    source = null
    seeking = null
    clock.removeCallbacks(seekTimeout)
    reconnecting = false
    recoveryStartedAt = null
    pendingRetry?.let(clock::removeCallbacks)
    pendingRetry = null
    releaseInput()
  }
}
