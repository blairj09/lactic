// The morning and evening notifications: worded by the web view (web/lib/daily-notices.ts) from
// the latest synced data, at most a day ahead, and set here as alarms. Each list replaces the
// waiting ones. When a reminder's alarm goes off, the phone first asks the computer whether the
// day's ride was done there, and stays quiet if it was. The list is kept in preferences, so the
// alarms come back after a restart. The iPhone's DailyNotices.swift does the same with iOS's
// scheduled notifications.

package fit.lactic.phone

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import com.fasterxml.jackson.core.type.TypeReference
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

@JsonIgnoreProperties(ignoreUnknown = true)
class DailyNoticeArg {
    var id: String = ""
    var kind: String = ""
    var day: String = ""
    /** Seconds since 1970. */
    var at: Double = 0.0
    var title: String = ""
    var body: String = ""
    var unridden: Boolean = false
}

object DailyNotices {
    private const val CHANNEL = "lactic.daily"
    private const val PREFS = "lactic.phone"
    private const val SAVED = "daily.waiting"
    const val TAPPED = "daily.tapped"
    const val FIRE = "fit.lactic.phone.DAILY_NOTICE"
    const val OPEN_EXTRA = "lactic.daily"
    /** Alarm request codes start here, one per notice in the list. */
    private const val CODE = 4300
    private const val MAX = 8
    private const val NOTIFICATION = 4290

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun saved(ctx: Context): List<DailyNoticeArg> = try {
        prefs(ctx).getString(SAVED, null)?.let { json.readValue(it, object : TypeReference<List<DailyNoticeArg>>() {}) } ?: emptyList()
    } catch (e: Exception) {
        emptyList()
    }

    fun replace(ctx: Context, notices: List<DailyNoticeArg>) {
        val list = notices.take(MAX)
        prefs(ctx).edit().putString(SAVED, json.writeValueAsString(list)).apply()
        arm(ctx, list)
    }

    /** Sets an alarm for each notice still to come, clearing the rest. */
    fun arm(ctx: Context, list: List<DailyNoticeArg> = saved(ctx)) {
        val alarms = ctx.getSystemService(AlarmManager::class.java)
        val now = System.currentTimeMillis()
        for (i in 0 until MAX) {
            val n = list.getOrNull(i)
            val intent = Intent(ctx, DailyNoticeReceiver::class.java).setAction(FIRE)
            if (n == null || (n.at * 1000).toLong() <= now) {
                PendingIntent.getBroadcast(ctx, CODE + i, intent, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let { alarms.cancel(it); it.cancel() }
                continue
            }
            intent.putExtra("id", n.id)
            val pending = PendingIntent.getBroadcast(ctx, CODE + i, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            // Inexact but allowed in Doze: no exact-alarm permission, and Android keeps it within minutes.
            alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, (n.at * 1000).toLong(), pending)
        }
    }

    private fun channel(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Morning and reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Recovery and today's workout in the morning, and a nudge while it's still to ride"
            })
        }
    }

    /** An alarm went off: shows it, unless it's a reminder for a ride the computer says is done. */
    fun fire(ctx: Context, id: String) {
        val n = saved(ctx).find { it.id == id } ?: return
        // Gone by more than an hour (the phone was off): too late to be useful.
        if (System.currentTimeMillis() - (n.at * 1000).toLong() > 3600_000) return
        if (n.unridden && rodeOnComputer(ctx, n.day)) return
        channel(ctx)
        val nm = NotificationManagerCompat.from(ctx)
        if (!nm.areNotificationsEnabled()) return
        val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
            it.putExtra(OPEN_EXTRA, true)
            PendingIntent.getActivity(ctx, 6, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val note = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(ctx.applicationInfo.icon)
            .setContentTitle(n.title)
            .setContentText(n.body.replace("\n", " · "))
            .setStyle(NotificationCompat.BigTextStyle().bigText(n.body))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(open)
            .build()
        // One at a time: the reminder replaces the morning's, the last call the reminder.
        try { nm.notify(NOTIFICATION, note) } catch (e: SecurityException) {}
    }

    /** Asks the computer, when it's reachable, whether the day's ride was done there. */
    private fun rodeOnComputer(ctx: Context, day: String): Boolean {
        val pairing = PairingStore.load(ctx) ?: return false
        return try {
            val reply = Link.send(pairing, "rode", nodes.objectNode().put("day", day), 8.0)
            PairingStore.save(ctx, pairing)
            reply.path("rode").asBoolean(false)
        } catch (e: Exception) {
            false
        }
    }
}

class DailyNoticeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ctx = context.applicationContext
        when (intent.action) {
            // Alarms don't survive a restart or an app update: set them again from the saved list.
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> DailyNotices.arm(ctx)
            DailyNotices.FIRE -> {
                val id = intent.getStringExtra("id") ?: return
                val done = goAsync()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        DailyNotices.fire(ctx, id)
                    } finally {
                        done.finish()
                    }
                }
            }
        }
    }
}
