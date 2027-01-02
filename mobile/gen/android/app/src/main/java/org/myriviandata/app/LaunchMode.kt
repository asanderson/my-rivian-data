package org.myriviandata.app

import android.content.Intent

/**
 * Which launcher entry started this process. Decided once, before native code
 * starts, and never changed: a running process cannot switch between Rivian
 * account access and sample data.
 */
object LaunchMode {
  const val LIVE = "live"
  const val DEMO = "demo"
  const val MAIN_ENTRY = "org.myriviandata.app.MainActivity"
  const val SAMPLE_ENTRY = "org.myriviandata.app.SampleLauncher"

  @Volatile
  var current: String? = null
    private set

  /** Only the sample launcher alias selects sample data. Extras and data are ignored. */
  fun requested(intent: Intent?): String =
    if (intent?.component?.className == SAMPLE_ENTRY) DEMO else LIVE

  @Synchronized
  fun fix(intent: Intent?) {
    if (current == null) current = requested(intent)
  }
}
