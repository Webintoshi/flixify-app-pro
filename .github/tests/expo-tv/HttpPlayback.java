package vip.flixify.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.PixelCopy;
import android.view.SurfaceView;
import android.view.ViewGroup.LayoutParams;
import android.view.accessibility.AccessibilityNodeInfo;
import org.videolan.libvlc.util.VLCVideoLayout;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;
import vip.flixify.player.VlcPlayback;

/** Exercises the installed app's player against local, generated HTTP streams. */
public final class HttpPlayback extends Instrumentation implements VlcPlayback.Listener {
  private final AtomicInteger frames = new AtomicInteger();
  private final AtomicInteger starts = new AtomicInteger();
  private final AtomicInteger reconnects = new AtomicInteger();
  private volatile String state = "";
  private volatile long frameAt;
  private volatile long dataAt;
  private volatile long recoveryMs = -1;
  private volatile long positionMs;
  private volatile long durationMs;
  private volatile boolean seekable;
  private VlcPlayback playback;
  private VLCVideoLayout output;
  private String scenario;

  @Override public void onCreate(Bundle arguments) {
    super.onCreate(arguments);
    scenario = arguments.getString("scenario", "movie");
    start();
  }
  @Override public void onState(String next) {
    state = next;
    if (next.equals("playing")) starts.incrementAndGet();
    if (next.equals("reconnecting")) {
      reconnects.incrementAndGet();
      if (scenario.equals("paused-live")) playback.setPaused(true);
    }
  }
  @Override public void onFirstData() { dataAt = SystemClock.elapsedRealtime(); }
  @Override public void onFirstFrame() {
    frameAt = SystemClock.elapsedRealtime();
    frames.incrementAndGet();
  }
  @Override public void onRecovered(long elapsedMs) { recoveryMs = elapsedMs; }
  @Override public void onProgress(long positionMs, long durationMs, boolean seekable) {
    this.positionMs = positionMs;
    this.durationMs = durationMs;
    this.seekable = seekable;
  }

  @Override public void onStart() {
    Bundle result = new Bundle();
    int code = Activity.RESULT_CANCELED;
    try {
      Intent launch = getTargetContext().getPackageManager().getLaunchIntentForPackage(getTargetContext().getPackageName());
      Activity activity = startActivitySync(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      waitUntil(this::loginVisible, 18_000, "The regular login screen never mounted");
      waitForIdleSync();
      runOnMainSync(() -> {
        output = new VLCVideoLayout(activity);
        activity.setContentView(output, new LayoutParams(-1, -1));
        playback = new VlcPlayback(activity, output, this);
      });
      waitUntil(() -> output.isAttachedToWindow() && output.getWidth() > 0 && output.getHeight() > 0,
        5_000, "The video layout never mounted");

      if (scenario.equals("live")) {
        testLive(result);
        result.putString("result", "HTTP_LIVE_RECOVERY_OK");
      } else if (scenario.equals("delayed-live")) {
        long opened = SystemClock.elapsedRealtime();
        open("/delayed-live.ts", true);
        waitUntil(() -> frames.get() == 1, 19_000, "Delayed live HTTP response never displayed");
        recordStartup(result, "delayed_live", opened);
        verifyPicture(result, "delayed_live");
        result.putString("result", "HTTP_DELAYED_LIVE_FIRST_FRAME_OK");
      } else if (scenario.equals("paused-live")) {
        testPausedLive();
        result.putString("result", "HTTP_PAUSED_LIVE_STAYS_STOPPED");
      } else if (scenario.equals("episode")) {
        testOnDemand(result, "/episode.mkv", "episode");
        result.putString("result", "HTTP_EPISODE_FRAME_PAUSE_RESUME_OK");
      } else {
        testOnDemand(result, "/clip.mp4", "movie");
        result.putString("result", "HTTP_MOVIE_FRAME_PAUSE_RESUME_OK");
      }
      code = Activity.RESULT_OK;
    } catch (Throwable failure) {
      result.putString("result", failure.getClass().getSimpleName() + ": " + failure.getMessage());
      result.putString("last_state", state);
    } finally {
      if (playback != null) runOnMainSync(() -> playback.close());
      finish(code, result);
    }
  }

  private void recordStartup(Bundle result, String name, long selected) {
    if (dataAt < selected || dataAt > frameAt) throw new AssertionError("First-data metric missing or out of order for " + name);
    result.putLong(name + "_first_data_ms", dataAt - selected);
    result.putLong(name + "_first_frame_ms", frameAt - selected);
  }

  private boolean loginVisible() {
    AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
    return root != null && !root.findAccessibilityNodeInfosByText("Kumandayla giriş yap").isEmpty();
  }

  private void testOnDemand(Bundle result, String path, String kind) {
    long selected = SystemClock.elapsedRealtime();
    open(path, false);
    waitUntil(() -> frames.get() == 1, 22_000, "No displayed " + kind + " frame");
    recordStartup(result, kind, selected);
    verifyPicture(result, kind);
    runOnMainSync(() -> playback.setPaused(true));
    waitUntil(() -> state.equals("paused"), 4_000, "Pause failed");
    int startsBeforeResume = starts.get();
    runOnMainSync(() -> playback.setPaused(false));
    waitUntil(() -> starts.get() > startsBeforeResume, 10_000, "Playback did not resume");
    waitUntil(() -> durationMs >= 30_000 && seekable, 4_000, "Playback timeline was not available");
    long beforeSeek = positionMs;
    runOnMainSync(() -> playback.seekBy(10));
    waitUntil(() -> positionMs >= beforeSeek + 7_000, 7_000, "Forward seek did not update the timeline");
  }

  private void testLive(Bundle result) throws IOException {
    long selected = SystemClock.elapsedRealtime();
    open("/live.ts", true);
    waitUntil(() -> frames.get() == 1, 22_000, "No displayed live frame");
    recordStartup(result, "live", selected);
    if (dataAt - selected < 2_000 && frameAt - selected > 9_000) {
      throw new AssertionError("Live software fallback exceeded the first-frame budget");
    }
    verifyPicture(result, "live");
    int playingBeforeStall = starts.get();
    freeze("/live.ts");
    waitUntil(() -> reconnects.get() == 1, 26_000, "Frozen stream did not trigger a reconnect");
    waitUntil(() -> starts.get() > playingBeforeStall, 15_000, "Live playback did not recover");
    waitUntil(() -> recoveryMs > 0, 2_000, "The native recovery measurement was missing");
    result.putLong("live_recovery_ms", recoveryMs);
    verifyPicture(result, "live_recovered");
    if (frames.get() != 1) throw new AssertionError("First-frame metric emitted again after reconnect");
    long switched = SystemClock.elapsedRealtime();
    open("/channel.ts", true);
    waitUntil(() -> frames.get() == 2, 22_000, "No displayed frame after switching channels");
    recordStartup(result, "channel", switched);
    verifyPicture(result, "channel");
  }

  private void testPausedLive() throws IOException {
    open("/paused-live.ts", true);
    waitUntil(() -> frames.get() == 1, 22_000, "No displayed frame before the pause test");
    freeze("/paused-live.ts");
    waitUntil(() -> state.equals("paused") && reconnects.get() == 1, 26_000,
      "Could not pause the stream while it was reconnecting");
    int started = starts.get();
    SystemClock.sleep(2_000);
    if (!state.equals("paused") || starts.get() != started) throw new AssertionError("Live restarted while paused");
  }

  private void open(String path, boolean live) {
    Uri uri = Uri.parse("http://10.0.2.2:18788" + path);
    runOnMainSync(() -> playback.open(uri, live, false, System.currentTimeMillis() + 120_000, false));
  }

  private void freeze(String path) throws IOException {
    try (Socket fixture = new Socket()) {
      fixture.connect(new InetSocketAddress("10.0.2.2", 18788), 2_000);
      fixture.setSoTimeout(2_000);
      String request = "POST /freeze" + path + " HTTP/1.0\r\nContent-Length: 0\r\n\r\n";
      fixture.getOutputStream().write(request.getBytes(StandardCharsets.US_ASCII));
      fixture.getOutputStream().flush();
      BufferedReader response = new BufferedReader(new InputStreamReader(fixture.getInputStream(), StandardCharsets.US_ASCII));
      String status = response.readLine();
      if (status == null || !status.startsWith("HTTP/1.0 204 ")) {
        throw new IOException("Could not freeze the active fixture connection: " + status);
      }
    }
  }

  private void verifyPicture(Bundle result, String kind) {
    waitUntil(() -> {
      int colors = videoColors();
      result.putInt(kind + "_surface_colored_samples", colors);
      return colors > 15;
    }, 4_000, "The " + kind + " video surface did not show the expected test pattern");
  }

  private int videoColors() {
    AtomicInteger samples = new AtomicInteger(-1);
    CountDownLatch copied = new CountDownLatch(1);
    runOnMainSync(() -> {
      int surfaceId = output.getResources().getIdentifier("surface_video", "id", getTargetContext().getPackageName());
      SurfaceView surface = output.findViewById(surfaceId);
      if (surface == null || !surface.getHolder().getSurface().isValid()) {
        copied.countDown();
        return;
      }
      Bitmap pixels = Bitmap.createBitmap(96, 54, Bitmap.Config.ARGB_8888);
      try {
        PixelCopy.request(surface, pixels, status -> {
          if (status == PixelCopy.SUCCESS) samples.set(countColors(pixels));
          else samples.set(-status - 1);
          pixels.recycle();
          copied.countDown();
        }, new Handler(Looper.getMainLooper()));
      } catch (IllegalArgumentException unavailableSurface) {
        pixels.recycle();
        copied.countDown();
      }
    });
    try {
      if (!copied.await(1, TimeUnit.SECONDS)) return -8;
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      throw new AssertionError("Interrupted while reading the rendered video", interrupted);
    }
    return samples.get();
  }

  private static int countColors(Bitmap pixels) {
    int colorful = 0;
    for (int y = pixels.getHeight() / 3; y < pixels.getHeight() * 2 / 3; y += 3) {
      for (int x = pixels.getWidth() / 4; x < pixels.getWidth() * 3 / 4; x += 3) {
        int pixel = pixels.getPixel(x, y);
        int red = (pixel >> 16) & 255;
        int green = (pixel >> 8) & 255;
        int blue = pixel & 255;
        if (Math.max(red, Math.max(green, blue)) - Math.min(red, Math.min(green, blue)) > 60) {
          colorful++;
        }
      }
    }
    return colorful;
  }

  private static void waitUntil(BooleanSupplier predicate, long timeout, String failure) {
    long end = SystemClock.elapsedRealtime() + timeout;
    while (!predicate.getAsBoolean()) {
      if (SystemClock.elapsedRealtime() >= end) throw new AssertionError(failure);
      SystemClock.sleep(50);
    }
  }
}
