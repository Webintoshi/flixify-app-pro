package vip.flixify.player

import android.net.Uri

/** The player's only source is a short-lived permission returned by /api/play.
 * CDN paths and queries are opaque. Neither determines the kind of playback. */
internal data class PlaybackSource(
  val uri: Uri,
  val mediaType: String,
  val live: Boolean,
  val audioOnly: Boolean,
  val expiresAt: Long
) {
  fun isCurrent() = expiresAt > System.currentTimeMillis()

  fun isValid() = allowedUri(uri) && when (mediaType) {
    "hls" -> true
    "mp4", "webm" -> !live
    else -> false
  }

  // Never allow a signed URL to escape via the generated data class toString().
  override fun toString() = "PlaybackSource(type=$mediaType, live=$live)"

  companion object {
    private val hosts = setOf("montanaserver-alparslan.com", "montanaserver-kursad.com")

    fun allowedUri(uri: Uri): Boolean {
      if (uri.scheme != "https" || !uri.isHierarchical || uri.userInfo != null ||
          uri.fragment != null || uri.toString().any { it <= ' ' || it == '\\' }) return false
      val host = uri.host?.lowercase() ?: return false
      val authority = uri.encodedAuthority?.lowercase()
      return host in hosts && (authority == host || authority == "$host:443")
    }
  }
}
