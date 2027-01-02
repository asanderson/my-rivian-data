package org.myriviandata.app

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.os.Process
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import app.tauri.plugin.PluginManager

/**
 * Native shell facts for the Rust host. The Rust side calls these directly;
 * no permission grants them to the interface.
 */
@TauriPlugin
class ShellPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun launchMode(invoke: Invoke) {
    val mode = LaunchMode.current
    if (mode == null) {
      invoke.reject("The launch mode was not fixed before native startup.")
      return
    }
    invoke.resolve(JSObject().put("mode", mode))
  }

  /** Remove the task, then end the process so native memory is cleared. */
  @Command
  fun closeApp(invoke: Invoke) {
    invoke.resolve()
    activity.runOnUiThread {
      // The plugin's own activity is stale if Android has recreated it since.
      (PluginManager.activity ?: activity).finishAndRemoveTask()
      Handler(Looper.getMainLooper()).postDelayed({ Process.killProcess(Process.myPid()) }, 300)
    }
  }
}
