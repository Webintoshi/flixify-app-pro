package vip.flixify.tv.qa.remote;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

/** Exercises the installed movie fixture with Android TV remote events. */
public final class ExoRemote extends Instrumentation {
  private static final String TARGET = "vip.flixify.tv.expo.preview";
  private File directory;

  @Override public void onCreate(Bundle arguments) {
    super.onCreate(arguments);
    start();
  }

  @Override public void onStart() {
    Bundle result = new Bundle();
    try {
      if (!TARGET.equals(getTargetContext().getPackageName())) {
        throw new IllegalStateException("Unexpected target");
      }
      directory = getTargetContext().getExternalFilesDir(null);
      if (directory == null) throw new IOException("Missing capture directory");
      startActivitySync(new Intent(Intent.ACTION_VIEW, Uri.parse("flixifytest://player/movie"))
          .setClassName(TARGET, TARGET + ".MainActivity")
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      capture("movie", 3000);
      sendKeyDownUpSync(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
      capture("paused", 800);
      sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_UP);
      SystemClock.sleep(800);
      sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_RIGHT);
      capture("preview", 1300);
      sendKeyDownUpSync(KeyEvent.KEYCODE_DPAD_CENTER);
      capture("selected", 1500);
      sendKeyDownUpSync(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE);
      capture("resumed", 1700);
      SystemClock.sleep(3300);
      hold(KeyEvent.KEYCODE_DPAD_RIGHT, "right", 1650);
      hold(KeyEvent.KEYCODE_DPAD_LEFT, "left", 1050);
      result.putString("status", "completed");
      finish(Activity.RESULT_OK, result);
    } catch (Exception failure) {
      result.putString("exception", failure.toString());
      finish(Activity.RESULT_CANCELED, result);
    }
  }

  private void hold(int keyCode, String direction, long duration) throws IOException {
    long down = SystemClock.uptimeMillis();
    sendKeySync(remoteEvent(down, keyCode, KeyEvent.ACTION_DOWN, 0));
    Bitmap moving;
    try {
      SystemClock.sleep(430);
      sendKeySync(remoteEvent(down, keyCode, KeyEvent.ACTION_DOWN, 1));
      SystemClock.sleep(duration);
      moving = getUiAutomation().takeScreenshot();
    } finally {
      // Release before PNG encoding. A slow emulator must not scrub to the end.
      sendKeySync(remoteEvent(down, keyCode, KeyEvent.ACTION_UP, 0));
    }
    save(direction + "-hold", moving);
    capture(direction + "-release", 2200);
  }

  private static KeyEvent remoteEvent(long down, int keyCode, int action, int repeat) {
    return new KeyEvent(down, SystemClock.uptimeMillis(), action, keyCode, repeat, 0,
        KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, InputDevice.SOURCE_DPAD);
  }

  private void capture(String name, long delay) throws IOException {
    SystemClock.sleep(delay);
    save(name, getUiAutomation().takeScreenshot());
  }

  private void save(String name, Bitmap bitmap) throws IOException {
    if (bitmap == null) throw new IOException("No screenshot for " + name);
    try (FileOutputStream out = new FileOutputStream(new File(directory, name + ".png"))) {
      if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)) {
        throw new IOException("PNG encoding failed for " + name);
      }
    } finally {
      bitmap.recycle();
    }
  }
}
