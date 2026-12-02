// The ride's interval alerts: a pop-up with a chime and buzz a few seconds before each change of
// target, worked out by the web view (web/lib/ride/interval-alerts.ts). Kept here on a timer, so
// they go off on time over a show playing full screen even when the web view is throttled in the
// background; the ride's foreground service (RideLive.kt) keeps the app running meanwhile. Each
// list replaces the waiting ones. The iPhone's IntervalAlerts.swift schedules them as notifications.

package fit.lactic.phone

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.fasterxml.jackson.annotation.JsonIgnoreProperties

@JsonIgnoreProperties(ignoreUnknown = true)
class IntervalAlertArg {
    var id: String = ""
    /** Seconds since 1970. */
    var at: Double = 0.0
    var title: String = ""
    var body: String = ""
}

object IntervalAlerts {
    /** Channels fix their sound once made, so one each for "sound" and "vibrate". */
    private const val SOUND = "lactic.interval"
    private const val QUIET = "lactic.interval-quiet"
    private const val NOTIFICATION = 4274
    private val main = Handler(Looper.getMainLooper())
    private val waiting = mutableListOf<Runnable>()

    private fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(SOUND) == null) {
            nm.createNotificationChannel(NotificationChannel(SOUND, "Interval alerts", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "A chime and buzz before each change of target"
                enableVibration(true)
            })
        }
        if (nm.getNotificationChannel(QUIET) == null) {
            nm.createNotificationChannel(NotificationChannel(QUIET, "Interval alerts, vibration only", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "A buzz before each change of target"
                setSound(null, null)
                enableVibration(true)
            })
        }
    }

    fun replace(ctx: Context, alerts: List<IntervalAlertArg>, mode: String) {
        val app = ctx.applicationContext
        main.post {
            waiting.forEach { main.removeCallbacks(it) }
            waiting.clear()
            if (mode == "off" || alerts.isEmpty()) {
                NotificationManagerCompat.from(app).cancel(NOTIFICATION)
                return@post
            }
            val now = System.currentTimeMillis()
            for (a in alerts) {
                val wait = (a.at * 1000).toLong() - now
                // Gone by (or going off right now): leave it be.
                if (wait < 1000) continue
                val r = Runnable { show(app, a, mode) }
                waiting.add(r)
                main.postDelayed(r, wait)
            }
        }
    }

    private fun press(ctx: Context, code: Int, name: String) = PendingIntent.getBroadcast(
        ctx, code,
        Intent(ctx, RideLiveReceiver::class.java).setAction(RideLiveService.PRESS).putExtra("name", name).putExtra("args", "[]"),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    private fun show(ctx: Context, a: IntervalAlertArg, mode: String) {
        channels(ctx)
        val nm = NotificationManagerCompat.from(ctx)
        if (!nm.areNotificationsEnabled()) return
        val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
            PendingIntent.getActivity(ctx, 5, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val n = NotificationCompat.Builder(ctx, if (mode == "vibrate") QUIET else SOUND)
            .setSmallIcon(ctx.applicationInfo.icon)
            .setContentTitle(a.title)
            .setContentText(a.body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            // Gone again once the interval's under way.
            .setTimeoutAfter(30_000)
            .setContentIntent(open)
            .addAction(0, "Pause", press(ctx, 21, "onPlayPause"))
            .addAction(0, "Skip", press(ctx, 22, "onSkip"))
            .build()
        try { nm.notify(NOTIFICATION, n) } catch (e: SecurityException) {}
    }
}
