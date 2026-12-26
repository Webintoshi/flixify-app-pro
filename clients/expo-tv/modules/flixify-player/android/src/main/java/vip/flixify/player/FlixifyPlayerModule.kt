package vip.flixify.player

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlixifyPlayerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlixifyPlayer")
    View(FlixifyPlayerView::class) {
      Events("onPlaybackState", "onFirstData", "onFirstFrame", "onStartup", "onRecovered", "onProgress", "onPreview")
      Prop("source") { view: FlixifyPlayerView, value: String -> view.streamUri = value }
      Prop("mediaType") { view: FlixifyPlayerView, value: String -> view.mediaType = value }
      Prop("live") { view: FlixifyPlayerView, value: Boolean -> view.live = value }
      Prop("measurementId", 0.0) { view: FlixifyPlayerView, value: Double -> view.measurementId = value }
      Prop("initialPositionMs", 0.0) { view: FlixifyPlayerView, value: Double -> view.initialPositionMs = value.toLong().coerceAtLeast(0L) }
      Prop("expiresAt") { view: FlixifyPlayerView, value: Double -> view.expiresAt = value.toLong() }
      Prop("audioOnly") { view: FlixifyPlayerView, value: Boolean -> view.audioOnly = value }
      Prop("paused") { view: FlixifyPlayerView, value: Boolean -> view.paused = value }
      Prop("volume", 100) { view: FlixifyPlayerView, value: Int -> view.volume = value }
      Prop("speed", 1.0) { view: FlixifyPlayerView, value: Double -> view.speed = value.toFloat() }
      Prop("fillScreen", false) { view: FlixifyPlayerView, value: Boolean -> view.fillScreen = value }
      AsyncFunction("seekBy") { view: FlixifyPlayerView, seconds: Int -> view.seekBy(seconds) }
      AsyncFunction("seekTo") { view: FlixifyPlayerView, positionMs: Double, measurementId: Double ->
        view.seekTo(positionMs, measurementId)
      }
      AsyncFunction("requestPreview") { view: FlixifyPlayerView, positionMs: Double, measurementId: Double, requestId: Double ->
        view.requestPreview(positionMs, measurementId, requestId)
      }
      AsyncFunction("cancelPreview") { view: FlixifyPlayerView -> view.cancelPreview() }
      AsyncFunction("tracks") { view: FlixifyPlayerView -> view.tracks() }
      AsyncFunction("selectTrack") { view: FlixifyPlayerView, type: String, id: Int -> view.selectTrack(type, id) }
      OnViewDidUpdateProps { view -> view.updatePlayback() }
      OnViewDestroys { view: FlixifyPlayerView -> view.dispose() }
    }
  }
}
