package vip.flixify.player

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlixifyVlcModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlixifyVlc")
    AsyncFunction("warmUp") {
      appContext.reactContext?.let { context -> VlcPlayback.warmUp(context) }
    }
    View(FlixifyVlcView::class) {
      Events("onPlaybackState", "onFirstData", "onFirstFrame", "onStartup", "onRecovered", "onProgress", "onPreview")
      Prop("source") { view: FlixifyVlcView, value: String -> view.streamUri = value }
      Prop("mediaType") { view: FlixifyVlcView, value: String -> view.mediaType = value }
      Prop("live") { view: FlixifyVlcView, value: Boolean -> view.live = value }
      Prop("measurementId", 0.0) { view: FlixifyVlcView, value: Double -> view.measurementId = value }
      Prop("initialPositionMs", 0.0) { view: FlixifyVlcView, value: Double -> view.initialPositionMs = value.toLong().coerceAtLeast(0L) }
      Prop("expiresAt") { view: FlixifyVlcView, value: Double -> view.expiresAt = value.toLong() }
      Prop("audioOnly") { view: FlixifyVlcView, value: Boolean -> view.audioOnly = value }
      Prop("paused") { view: FlixifyVlcView, value: Boolean -> view.paused = value }
      Prop("volume", 100) { view: FlixifyVlcView, value: Int -> view.volume = value }
      Prop("speed", 1.0) { view: FlixifyVlcView, value: Double -> view.speed = value.toFloat() }
      Prop("fillScreen", false) { view: FlixifyVlcView, value: Boolean -> view.fillScreen = value }
      AsyncFunction("seekBy") { view: FlixifyVlcView, seconds: Int -> view.seekBy(seconds) }
      AsyncFunction("seekTo") { view: FlixifyVlcView, positionMs: Double, measurementId: Double ->
        view.seekTo(positionMs, measurementId)
      }
      AsyncFunction("requestPreview") { view: FlixifyVlcView, positionMs: Double, measurementId: Double, requestId: Double ->
        view.requestPreview(positionMs, measurementId, requestId)
      }
      AsyncFunction("cancelPreview") { view: FlixifyVlcView -> view.cancelPreview() }
      AsyncFunction("tracks") { view: FlixifyVlcView -> view.tracks() }
      AsyncFunction("selectTrack") { view: FlixifyVlcView, type: String, id: Int -> view.selectTrack(type, id) }
      OnViewDidUpdateProps { view -> view.updatePlayback() }
      OnViewDestroys { view: FlixifyVlcView -> view.dispose() }
    }
  }
}
