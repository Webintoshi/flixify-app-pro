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
import javax.net.ssl.HttpsURLConnection
import java.util.concurrent.Executors

/** A single validated film/episode. Never opens another continuous playback stream. */
internal class ScenePreview(uri: Uri) {
  companion object {
    private val worker = Executors.newSingleThreadExecutor()
    private const val WIDTH = 320
    private const val HEIGHT = 180
  }

  private val main = Handler(Looper.getMainLooper())
  private val file = PreviewFile(uri)
  private var active: Read? = null

  fun request(positionMs: Long, expiresAt: Long, deliver: (String) -> Unit) {
    cancel()
    val task = Read(file, expiresAt)
    active = task
    worker.execute {
      if (task.cancelled) return@execute
      val image = try {
        task.use { extract(it, positionMs) }
      } catch (_: Exception) {
        // A missing byte range, unsupported codec or decoder contention must
        // leave the actual player and the time-only scrubber usable.
        ""
      }
      main.post {
        if (active === task) {
          active = null
          if (System.currentTimeMillis() < expiresAt) deliver(image)
        }
      }
    }
  }

  fun cancel() {
    active?.cancelled = true
    active = null
  }

  private fun extract(data: Read, positionMs: Long): String {
    val reader = MediaMetadataRetriever()
    try {
      reader.setDataSource(data)
      data.checkActive()
      val timeUs = positionMs * 1000L
      val mode = MediaMetadataRetriever.OPTION_CLOSEST_SYNC
      val frame = if (Build.VERSION.SDK_INT >= 27) {
        reader.getScaledFrameAtTime(timeUs, mode, WIDTH, HEIGHT)
      } else {
        // Older Android versions cannot downscale during extraction.
        val w = reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()
        val h = reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()
        if (w == null || h == null || w !in 1..1920 || h !in 1..1080) return ""
        val raw = reader.getFrameAtTime(timeUs, mode) ?: return ""
        val scale = minOf(1f, WIDTH.toFloat() / raw.width, HEIGHT.toFloat() / raw.height)
        val small = Bitmap.createScaledBitmap(raw, (raw.width * scale).toInt().coerceAtLeast(1),
          (raw.height * scale).toInt().coerceAtLeast(1), true)
        if (raw !== small) raw.recycle()
        small
      } ?: return ""
      try {
        data.checkActive()
        val bytes = ByteArrayOutputStream()
        if (!frame.compress(Bitmap.CompressFormat.JPEG, 78, bytes)) return ""
        return "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
      } finally {
        frame.recycle()
      }
    } finally {
      reader.release()
    }
  }

  /** MediaDataSource callbacks can run on binder threads. Bound the work of
   * one extraction even when a malformed file causes many random reads. */
  private class Read(private val file: PreviewFile, private val expiresAt: Long) : MediaDataSource() {
    @Volatile var cancelled = false
    private val deadline = SystemClock.elapsedRealtime() + 4_000L
    private var remaining = 16

    fun checkActive() {
      if (cancelled || System.currentTimeMillis() >= expiresAt || SystemClock.elapsedRealtime() >= deadline) {
        throw IOException("Preview no longer active")
      }
    }

    private fun block(start: Long) = file.block(start, ::checkActive) {
      if (remaining-- <= 0) throw IOException("Preview read limit")
    }

    @Synchronized override fun getSize(): Long {
      checkActive()
      if (file.size < 0L) block(0L)
      return file.size
    }

    @Synchronized override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
      if (size == 0) return 0
      val length = getSize()
      if (position < 0L || position >= length) return -1
      var copied = 0
      while (copied < size && position + copied < length) {
        val at = position + copied
        val within = (at % BLOCK_SIZE).toInt()
        val data = block(at - within)
        val count = minOf(size - copied, data.size - within)
        data.copyInto(buffer, offset + copied, within, within + count)
        copied += count
      }
      return copied
    }

    override fun close() = Unit // Each range connection is closed before returning its bytes.
  }
}

private const val BLOCK_SIZE = 128 * 1024
private val rangePattern = Regex("bytes (\\d+)-(\\d+)/(\\d+)", RegexOption.IGNORE_CASE)

// Reuse the file header and nearby blocks only during this player's session.
// 8 x 128 KiB maximum resident data. No provider URL or media is written to disk.
private class PreviewFile(private val uri: Uri) {
  private val blocks = LinkedHashMap<Long, ByteArray>(8, 0.75f, true)
  @Volatile var size = -1L
    private set

  @Synchronized fun block(start: Long, checkActive: () -> Unit, charge: () -> Unit): ByteArray {
    checkActive()
    blocks[start]?.let { return it }
    charge()
    val url = URL(uri.toString())
    if (!PlaybackSource.allowedUri(uri) || url.authority != uri.encodedAuthority) throw IOException("Invalid source")
    val end = start + BLOCK_SIZE - 1
    val connection = url.openConnection() as HttpsURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.useCaches = false
      connection.connectTimeout = 1_200
      connection.readTimeout = 1_200
      connection.setRequestProperty("Accept-Encoding", "identity")
      connection.setRequestProperty("Range", "bytes=$start-$end")
      if (connection.responseCode != HttpURLConnection.HTTP_PARTIAL) throw IOException("Range unavailable")
      val range = rangePattern.matchEntire(connection.getHeaderField("Content-Range").orEmpty())
        ?: throw IOException("Missing range")
      val length = range.groupValues[3].toLongOrNull() ?: throw IOException("Invalid length")
      val last = minOf(end, length - 1)
      if (length <= start || (size >= 0L && length != size) ||
          range.groupValues[1].toLongOrNull() != start || range.groupValues[2].toLongOrNull() != last) {
        throw IOException("Unexpected range")
      }
      val bytes = ByteArray((last - start + 1).toInt())
      connection.inputStream.use { input ->
        var count = 0
        while (count < bytes.size) {
          checkActive()
          val n = input.read(bytes, count, bytes.size - count)
          if (n <= 0) throw IOException("Short range")
          count += n
        }
      }
      size = length
      if (blocks.size >= 8) blocks.remove(blocks.keys.first())
      blocks[start] = bytes
      return bytes
    } finally {
      connection.disconnect()
    }
  }
}
