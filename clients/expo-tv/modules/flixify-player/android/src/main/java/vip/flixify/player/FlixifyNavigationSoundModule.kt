package vip.flixify.player

import android.media.AudioAttributes
import android.media.SoundPool
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FlixifyNavigationSoundModule : Module() {
  private var pool: SoundPool? = null
  private var sample = 0
  private var stream = 0
  private var ready = false
  private var lastItem = ""

  override fun definition() = ModuleDefinition {
    Name("FlixifyNavigationSound")
    AsyncFunction("prepare") { prepare() }.runOnQueue(Queues.MAIN)
    AsyncFunction("focus") { item: String ->
      val sound = pool
      if (ready && sound != null && item != lastItem) {
        stopCue()
        stream = sound.play(sample, 0.6f, 0.6f, 1, 0, 1f)
        if (stream != 0) lastItem = item
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("stop") { stopCue() }.runOnQueue(Queues.MAIN)

    OnActivityEntersBackground { stopCue() }
    OnDestroy {
      pool?.release()
      pool = null
      ready = false
    }
  }

  private fun prepare() {
    val context = appContext.reactContext?.applicationContext ?: return
    if (pool != null) return
    val audio = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    val sound = SoundPool.Builder().setMaxStreams(1).setAudioAttributes(audio).build()
    pool = sound
    sound.setOnLoadCompleteListener { source, loaded, status ->
      if (source === pool && loaded == sample) ready = status == 0
    }
    sample = sound.load(context, R.raw.poster_move, 1)
  }

  private fun stopCue() {
    if (stream != 0) pool?.stop(stream)
    stream = 0
    lastItem = ""
  }
}
