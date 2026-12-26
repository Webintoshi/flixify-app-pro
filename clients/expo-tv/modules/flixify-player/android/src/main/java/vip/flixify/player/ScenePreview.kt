package vip.flixify.player

import android.graphics.Bitmap
import android.media.MediaDataSource
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

/** One validated movie or episode. The main player is never moved to generate a still. */
internal class ScenePreview(private val uri: Uri) {
  companion object {
    private val worker = ThreadPoolExecutor(1, 1, 0L, TimeUnit.MILLISECONDS, LinkedBlockingQueue<Runnable>())
    private val disconnects = Executors.newSingleThreadExecutor()
    private const val WIDTH = 320
    private const val HEIGHT = 180
    private const val IDLE_MS = 6_000L
  }

  private val main = Handler(Looper.getMainLooper())
  private var active: Request? = null
  private var queued: Runnable? = null

  // Only the worker touches this retriever. Keep its parsed movie index while
  // scrubbing, then release the decoder and all media bytes on idle or cancel.
  private var decoder: Decoder? = null
  private val idle = Runnable { worker.execute { release() } }

  fun request(positionMs: Long, expiresAt: Long, deliver: (String) -> Unit) {
    main.removeCallbacks(idle)
    val previous = active
    if (previous != null && previous.positionMs == positionMs && previous.expiresAt == expiresAt) {
      previous.deliver = deliver
      return
    }
    cancelPending()
    val task = Request(positionMs, expiresAt, deliver)
    active = task
    val work = Runnable {
      if (task.cancelled) return@Runnable
      val image = try {
        task.checkActive()
        val session = decoder ?: Decoder(uri).also { decoder = it }
        session.extract(task)
      } catch (_: Exception) {
        // No usable byte ranges or codec available. Keep the time-only scrubber.
        ""
      }
      if (task.cancelled || image.isEmpty()) release()
      main.post {
        if (active === task) {
          active = null
          queued = null
          val lifetime = expiresAt - System.currentTimeMillis()
          main.postDelayed(idle, lifetime.coerceIn(0L, IDLE_MS))
          if (lifetime > 0L) task.deliver(image)
        }
      }
    }
    queued = work
    worker.execute(work)
  }

  fun cancel() {
    main.removeCallbacks(idle)
    cancelPending()
    worker.execute { release() }
  }

  private fun cancelPending() {
    queued?.let { worker.remove(it) }
    queued = null
    active?.cancel()
    active = null
  }

  private fun release() {
    val session = decoder ?: return
    decoder = null
    try {
      session.reader.release()
    } catch (_: Exception) {
      // A cancelled MediaDataSource may already have been closed by Android.
    }
  }

  private class Request(val positionMs: Long, val expiresAt: Long, var deliver: (String) -> Unit) {
    @Volatile var cancelled = false
      private set
    @Volatile var connection: HttpsURLConnection? = null
    private val deadline = SystemClock.elapsedRealtime() + 4_800L
    // Large MP4 sample tables can exceed 2 MiB before a single frame is read.
    // Cap both requests and bytes, including short ranges and fallback frames.
    private var remaining = 20

    fun cancel() {
      cancelled = true
      val current = connection ?: return
      // disconnect can block on some Android versions. Never call it on the UI thread.
      disconnects.execute { try { current.disconnect() } catch (_: Exception) {} }
    }

    fun timeLeft() = minOf(expiresAt - System.currentTimeMillis(), deadline - SystemClock.elapsedRealtime())

    fun checkActive() {
      if (cancelled || timeLeft() <= 0L) throw IOException("Preview no longer active")
    }

    fun charge() {
      checkActive()
      if (remaining-- <= 0) throw IOException("Preview read limit")
    }
  }

  private class Decoder(uri: Uri) {
    val reader = MediaMetadataRetriever()
    private val data = Read(uri)
    private var ready = false

    fun extract(task: Request): String {
      data.active = task
      try {
        if (!ready) {
          reader.setDataSource(data)
          ready = true
        }
        task.checkActive()
        val timeUs = task.positionMs * 1000L
        val frame = usefulFrame(task, timeUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
          ?: usefulFrame(task, timeUs, MediaMetadataRetriever.OPTION_CLOSEST)
          ?: usefulFrame(task, timeUs + 500_000L, MediaMetadataRetriever.OPTION_NEXT_SYNC)
          ?: return ""
        try {
          task.checkActive()
          val bytes = ByteArrayOutputStream()
          if (!frame.compress(Bitmap.CompressFormat.JPEG, 78, bytes)) return ""
          return "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
        } finally {
          frame.recycle()
        }
      } finally {
        data.active = null
      }
    }

    private fun usefulFrame(task: Request, timeUs: Long, mode: Int): Bitmap? {
      task.checkActive()
      if (mode != MediaMetadataRetriever.OPTION_CLOSEST_SYNC && task.timeLeft() < 800L) return null
      val frame = if (Build.VERSION.SDK_INT >= 27) {
        try {
          reader.getScaledFrameAtTime(timeUs, mode, WIDTH, HEIGHT)
        } catch (_: RuntimeException) {
          null
        }
      } else null
      // Some TV decoders return null for the scaled API only. Never allocate
      // a full 4K frame as the fallback on a memory-constrained device.
      val candidate = frame ?: downsample(task, timeUs, mode) ?: return null
      if (!task.cancelled && !blank(candidate)) return candidate
      candidate.recycle()
      return null
    }

    private fun downsample(task: Request, timeUs: Long, mode: Int): Bitmap? {
      task.checkActive()
      val w = reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: return null
      val h = reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: return null
      if (w !in 1..1920 || h !in 1..1080) return null
      val raw = reader.getFrameAtTime(timeUs, mode) ?: return null
      val scale = minOf(1f, WIDTH.toFloat() / raw.width, HEIGHT.toFloat() / raw.height)
      if (scale == 1f) return raw
      return try {
        Bitmap.createScaledBitmap(raw, (raw.width * scale).toInt().coerceAtLeast(1),
          (raw.height * scale).toInt().coerceAtLeast(1), true)
      } finally {
        raw.recycle()
      }
    }

    // Sample the interior, ignoring letterbox bars. Keep dark scenes with
    // visible detail. Only an essentially black frame triggers another decode.
    private fun blank(bitmap: Bitmap): Boolean {
      if (Build.VERSION.SDK_INT >= 26 && bitmap.config == Bitmap.Config.HARDWARE) return false
      for (y in 2..6) for (x in 1..11) {
        val rgb = bitmap.getPixel(bitmap.width * x / 12, bitmap.height * y / 8)
        if ((rgb shr 16 and 255) > 18 || (rgb shr 8 and 255) > 18 || (rgb and 255) > 18) return false
      }
      return true
    }
  }

  /** Binder callbacks can occur on other threads. Serialise reads and reuse
   * only a few blocks for this validated source. No disk cache or redirects. */
  private class Read(private val uri: Uri) : MediaDataSource() {
    @Volatile var active: Request? = null
    private var length = -1L
    private val blocks = LinkedHashMap<Long, ByteArray>(6, 0.75f, true)

    private fun request(): Request = active?.also { it.checkActive() } ?: throw IOException("Inactive preview")

    @Synchronized override fun getSize(): Long {
      val task = request()
      if (length < 0L) block(0L, task)
      return length
    }

    @Synchronized override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
      if (size == 0) return 0
      val task = request()
      if (position < 0L || position >= getSize()) return -1
      var copied = 0
      while (copied < size && position + copied < length) {
        task.checkActive()
        val at = position + copied
        val start = blocks.entries.firstOrNull { at >= it.key && at - it.key < it.value.size }?.key ?: at
        val data = block(start, task)
        val within = (at - start).toInt()
        val count = minOf(size - copied, data.size - within)
        data.copyInto(buffer, offset + copied, within, within + count)
        copied += count
      }
      return copied
    }

    override fun close() {
      active = null
    }

    private fun block(start: Long, task: Request): ByteArray {
      blocks[start]?.let { return it }
      task.charge()
      if (!PlaybackSource.allowedUri(uri)) throw IOException("Invalid source")
      val url = URL(uri.toString())
      if (url.authority != uri.encodedAuthority) throw IOException("Invalid authority")
      // At most 7.5 MiB over the network per target, 2.25 MiB retained.
      val end = start + BLOCK_SIZE - 1
      val connection = url.openConnection() as HttpsURLConnection
      task.connection = connection
      try {
        task.checkActive()
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        val timeout = task.timeLeft().coerceIn(1L, 1_600L).toInt()
        connection.connectTimeout = timeout
        connection.readTimeout = timeout
        connection.setRequestProperty("Accept-Encoding", "identity")
        connection.setRequestProperty("Range", "bytes=$start-$end")
        if (connection.responseCode != HttpURLConnection.HTTP_PARTIAL) throw IOException("Range unavailable")
        val range = rangePattern.matchEntire(connection.getHeaderField("Content-Range").orEmpty().trim())
          ?: throw IOException("Missing range")
        val size = range.groupValues[3].toLongOrNull() ?: throw IOException("Invalid length")
        val last = range.groupValues[2].toLongOrNull() ?: throw IOException("Invalid range")
        // A CDN may cap a valid partial response below the requested end.
        if (size <= start || (length >= 0L && length != size) || range.groupValues[1].toLongOrNull() != start ||
            last !in start..minOf(end, size - 1)) throw IOException("Unexpected range")
        val bytes = ByteArray((last - start + 1).toInt())
        connection.inputStream.use { input ->
          var count = 0
          while (count < bytes.size) {
            task.checkActive()
            val n = input.read(bytes, count, bytes.size - count)
            if (n <= 0) throw IOException("Short range")
            count += n
          }
        }
        length = size
        if (blocks.size >= 6) blocks.remove(blocks.keys.first())
        blocks[start] = bytes
        return bytes
      } finally {
        task.connection = null
        connection.disconnect()
      }
    }
  }
}

private const val BLOCK_SIZE = 384 * 1024
private val rangePattern = Regex("bytes (\\d+)-(\\d+)/(\\d+)", RegexOption.IGNORE_CASE)
