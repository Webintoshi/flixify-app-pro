package vip.flixify.player

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlixifyVlcModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlixifyVlc")
    View(FlixifyVlcView::class) {
      Events("onPlaybackState", "onFirstFrame")
      Prop("source") { view: FlixifyVlcView, value: String -> view.setSource(value) }
      Prop("paused") { view: FlixifyVlcView, paused: Boolean -> view.setPaused(paused) }
      AsyncFunction("seekBy") { view: FlixifyVlcView, seconds: Int -> view.seekBy(seconds) }
      OnViewDestroys { view: FlixifyVlcView -> view.dispose() }
    }
  }
}
