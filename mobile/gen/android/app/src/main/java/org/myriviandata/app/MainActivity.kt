package org.myriviandata.app

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AlertDialog
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Fix the mode before native code starts. It never changes inside this process.
    LaunchMode.fix(intent)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // The activity can be recreated in a living process by the other launcher entry.
    offerModeSwitch(intent)

    // Keep the interface clear of the status bar, navigation bar, cutout and keyboard.
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }

    // Back leaves the app in the background instead of destroying the interface.
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        moveTaskToBack(true)
      }
    })
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    offerModeSwitch(intent)
  }

  /** The mode of a running process never changes; offer a restart when the other entry was chosen. */
  private fun offerModeSwitch(intent: Intent) {
    val requested = LaunchMode.requested(intent)
    if (requested == LaunchMode.current) return
    AlertDialog.Builder(this)
      .setTitle(R.string.switch_mode_title)
      .setMessage(if (requested == LaunchMode.DEMO) R.string.switch_to_sample else R.string.switch_to_account)
      .setNegativeButton(android.R.string.cancel, null)
      .setPositiveButton(R.string.switch_mode_confirm) { _, _ -> RestartActivity.restart(this, requested) }
      .show()
  }
}
