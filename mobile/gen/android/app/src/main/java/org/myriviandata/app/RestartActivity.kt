package org.myriviandata.app

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.os.Bundle
import android.os.Process

/**
 * Runs in its own process. It ends the app process and starts the chosen
 * launcher entry in a fresh one, so the new mode is fixed at process start.
 * Not exported: only this app can start it.
 */
class RestartActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val pid = intent.getIntExtra(PID, 0)
    val entry = intent.getStringExtra(ENTRY)
    if (pid > 0) Process.killProcess(pid)
    if (entry == LaunchMode.MAIN_ENTRY || entry == LaunchMode.SAMPLE_ENTRY) {
      startActivity(
        Intent(Intent.ACTION_MAIN)
          .addCategory(Intent.CATEGORY_LAUNCHER)
          .setComponent(ComponentName(packageName, entry))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
      )
    }
    finish()
    Process.killProcess(Process.myPid())
  }

  companion object {
    private const val PID = "pid"
    private const val ENTRY = "entry"

    /**
     * The caller must not remove its task: this activity joins it and would be removed
     * before running. onCreate ends the old process, and CLEAR_TASK clears the old task.
     */
    fun restart(activity: Activity, mode: String) {
      activity.startActivity(
        Intent(activity, RestartActivity::class.java)
          .putExtra(PID, Process.myPid())
          .putExtra(ENTRY, if (mode == LaunchMode.DEMO) LaunchMode.SAMPLE_ENTRY else LaunchMode.MAIN_ENTRY)
      )
    }
  }
}
