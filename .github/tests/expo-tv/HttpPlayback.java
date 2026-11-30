package vip.flixify.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.ViewGroup.LayoutParams;
import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.util.VLCVideoLayout;
import java.util.Arrays;

/** Tests the engine inside the installed preview, outside any subscriber account. */
public final class HttpPlayback extends Instrumentation {
  private MediaPlayer player;
  private Media media;
  private LibVLC engine;

  @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }
  @Override public void onStart() {
    Bundle result = new Bundle();
    int code = Activity.RESULT_CANCELED;
    try {
      Intent launch = getTargetContext().getPackageManager().getLaunchIntentForPackage(getTargetContext().getPackageName());
      Activity activity = startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      runOnMainSync(() -> {
        VLCVideoLayout output = new VLCVideoLayout(activity);
        activity.addContentView(output, new LayoutParams(-1, -1));
        engine = new LibVLC(activity, Arrays.asList("--quiet", "--stats"));
        player = new MediaPlayer(engine);
        player.attachViews(output, null, true, false);
        media = new Media(engine, Uri.parse("http://127.0.0.1:18788/clip.mp4"));
        media.setHWDecoderEnabled(true, false);
        player.setMedia(media);
        player.play();
      });
      long deadline = SystemClock.elapsedRealtime() + 45000;
      while (frames() < 1 && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(160);
      if (frames() < 1) throw new AssertionError("No decoded video frame");
      runOnMainSync(() -> player.pause());
      for(int i=0;i<40 && player.isPlaying();i++) SystemClock.sleep(100);
      if (player.isPlaying()) throw new AssertionError("Pause failed");
      int beforeResume = frames();
      runOnMainSync(() -> player.play());
      for(int i=0;i<100 && frames()<=beforeResume;i++) SystemClock.sleep(100);
      if(frames()<=beforeResume) throw new AssertionError("No frame after resume");
      result.putString("result", "HTTP_FRAME_PAUSE_RESUME_OK"); code = Activity.RESULT_OK;
    } catch(Throwable failure) {
      result.putString("result", failure.getClass().getSimpleName()+": "+failure.getMessage());
    } finally {
      runOnMainSync(() -> {
        if(player!=null){player.stop();player.detachViews();player.release();}
        if(media!=null)media.release();
        if(engine!=null)engine.release();
      });
      finish(code, result);
    }
  }
  private int frames(){return media.getStats()==null?0:media.getStats().displayedPictures;}
}
