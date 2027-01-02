// What Health Connect opens from its permission screen ("Read privacy policy"): why Lactic asks.

package fit.lactic.phone

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle

class HealthRationaleActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AlertDialog.Builder(this)
            .setTitle("Lactic and Health Connect")
            .setMessage(
                "Lactic reads your sleep, heart rate variability, resting heart rate, breathing rate, heart rate, " +
                    "active energy, steps, VO2 max, workouts and distance to work out how recovered you are and to fit your " +
                    "training to it, also in the background so it's ready when you open the app. It adds your rides as " +
                    "cycling workouts with heart rate, power, cadence, distance and energy.\n\n" +
                    "Your data stays on this phone and the computer you paired it with. Lactic has no servers that " +
                    "receive it. It only leaves your devices if you connect a service yourself, such as an AI coach.",
            )
            .setPositiveButton("OK") { _, _ -> finish() }
            .setNeutralButton("Privacy policy") { _, _ ->
                try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://lactic.fit/privacy"))) } catch (e: ActivityNotFoundException) {}
                finish()
            }
            .setOnCancelListener { finish() }
            .show()
    }
}
