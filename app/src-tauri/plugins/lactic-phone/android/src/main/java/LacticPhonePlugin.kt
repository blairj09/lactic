// Lactic on Android: Health Connect, Bluetooth, and the link to the rider's computer. The same
// commands as the iPhone's Swift plugin (ios/Sources/LacticPhonePlugin.swift), so the web layer
// (src/phone/plugin.ts) is the same on both; Android adds the ble_* commands, because btleplug
// can't run here (src/bluetooth/backend.ts sends Bluetooth to this plugin on Android).
//
// Health: reads in the Shortcut's column format (Health.kt), a background read about every 15
// minutes when recovery data changed (HealthWorker.kt), rides written as cycling sessions.
// The computer: the pairing key from its QR code, kept encrypted under an Android Keystore key
// (Pairing.kt); every request sealed with AES-256-GCM and posted over the local network (Link.kt).
// The rider's API keys: kept for the core's secrets.rs under another Keystore key (Keys.kt).

package fit.lactic.phone

import android.Manifest
import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.graphics.drawable.Icon
import android.util.Rational
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.PermissionController
import app.tauri.PermissionState
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import com.fasterxml.jackson.annotation.JsonIgnoreProperties
import com.fasterxml.jackson.databind.JsonNode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@InvokeArg
class ReadArgs {
    var days: Int? = null
}

@InvokeArg
class AckArgs {
    var ids: List<String> = emptyList()
}

@InvokeArg
class PairArgs {
    var url: String = ""
}

@InvokeArg
class SendArgs {
    var kind: String = ""
    var body: JsonNode? = null
    var timeout: Double? = null
}

@InvokeArg
@JsonIgnoreProperties(ignoreUnknown = true)
class WorkoutArgs {
    var id: String = ""
    var name: String? = null
    /** Unix seconds. */
    var start: Double = 0.0
    var end: Double = 0.0
    var indoor: Boolean = true
    var kcal: Double? = null
    var distanceMeters: Double? = null
    /** [seconds from start, value] pairs. */
    var heartRate: List<List<Double>>? = null
    var power: List<List<Double>>? = null
    var cadence: List<List<Double>>? = null
    /** Recorded in Lactic: with heart rate, it's saved beside another app's copy that has none. */
    var recordedHere: Boolean = false
}

@InvokeArg
class ImageArgs {
    var name: String = ""
    /** PNG, base64. */
    var data: String = ""
}

@InvokeArg
class KeysArgs {
    var text: String? = null
}

@InvokeArg
@JsonIgnoreProperties(ignoreUnknown = true)
class RideAlertsArgs {
    var alerts: List<IntervalAlertArg> = emptyList()
    var mode: String = "sound"
}

@InvokeArg
class RideActivityArgs {
    var json: String = ""
}

@InvokeArg
class EndRideActivityArgs {
    var linger: Boolean = false
}

@InvokeArg
class DailyNoticesArgs {
    var notices: List<DailyNoticeArg> = emptyList()
}

@InvokeArg
class OnArgs {
    var on: Boolean = false
}

@InvokeArg
class WebAuthArgs {
    var url: String = ""
    var scheme: String = ""
}

@InvokeArg
class BleIdArgs {
    var id: String = ""
}

@InvokeArg
class BleCharArgs {
    var id: String = ""
    var service: String = ""
    var characteristic: String = ""
    var on: Boolean = false
    var value: List<Int>? = null
    var withResponse: Boolean = true
}

@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT], alias = "bluetooth"),
        Permission(strings = [Manifest.permission.ACCESS_FINE_LOCATION], alias = "bluetoothLegacy"),
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications"),
        // By name: the SDK this compiles against (36) doesn't have the constant yet.
        Permission(strings = ["android.permission.ACCESS_LOCAL_NETWORK"], alias = "localNetwork"),
    ],
)
class LacticPhonePlugin(private val activity: Activity) : Plugin(activity) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val ctx get() = activity.applicationContext
    private val ble by lazy { Ble(ctx) { event, payload -> triggerObject(event, payload) } }
    private val prefs get() = ctx.getSharedPreferences("lactic.phone", Activity.MODE_PRIVATE)

    companion object {
        private const val ASKED = "health.asked"
        private const val RIDE_ASKED = "rideLive.asked"
        private const val NETWORK_ASKED = "localNetwork.asked"
        private const val NETWORK_DENIED = "Lactic needs the Nearby devices permission to reach your computer over Wi-Fi. Allow it in Settings → Apps → Lactic → Permissions."

        /** The running plugin, for background reads to tell the open app. */
        @Volatile
        var current: LacticPhonePlugin? = null
    }

    init {
        current = this
        // Every launch: keep the background read going once the rider has connected Health Connect.
        if (prefs.getBoolean(ASKED, false)) HealthWorker.schedule(ctx)
    }

    fun healthArrived(id: String) {
        triggerObject("health", mapOf("pending" to id))
    }

    /** Runs `work` off the main thread and answers with what it returns, or its error. */
    private fun answer(invoke: Invoke, work: suspend () -> Any?) {
        scope.launch {
            try {
                when (val v = work()) {
                    null, Unit -> invoke.resolve()
                    else -> invoke.resolveObject(v)
                }
            } catch (e: Exception) {
                invoke.reject(e.message ?: e.javaClass.simpleName)
            }
        }
    }

    // --- Status and Health Connect -------------------------------------------------------------

    @Command
    fun status(invoke: Invoke) {
        answer(invoke) {
            val p = PairingStore.load(ctx)
            mapOf(
                "healthAvailable" to Health.available(ctx),
                "healthAsked" to prefs.getBoolean(ASKED, false),
                "healthInstall" to Health.needsInstall(ctx),
                "pending" to Queue.list(ctx).size,
                "paired" to p?.let { mapOf("computer" to it.computer, "deviceId" to it.deviceId, "lastSentAt" to it.lastSentAt) },
            )
        }
    }

    @Command
    fun authorizeHealth(invoke: Invoke) {
        if (!Health.available(ctx)) {
            if (Health.needsInstall(ctx)) {
                // Android 13 and older: Health Connect comes from the Play Store.
                val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=${Health.PROVIDER}&url=healthconnect%3A%2F%2Fonboarding"))
                    .setPackage("com.android.vending").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try { activity.startActivity(market) } catch (e: Exception) {}
                return invoke.reject("Install or update Health Connect from the Play Store, then come back and connect it.")
            }
            return invoke.reject("Health Connect isn't available on this phone")
        }
        val intent = PermissionController.createRequestPermissionResultContract(Health.PROVIDER).createIntent(activity, Health.permissions)
        startActivityForResult(invoke, intent, "healthAuthorized")
    }

    @ActivityCallback
    private fun healthAuthorized(invoke: Invoke, result: ActivityResult) {
        prefs.edit().putBoolean(ASKED, true).apply()
        HealthWorker.schedule(ctx)
        answer(invoke) {
            // What Health Connect says was allowed, not just this sheet's answer.
            mapOf("granted" to Health.granted(ctx).any { it.startsWith("android.permission.health.READ_") })
        }
    }

    @Command
    fun readHealth(invoke: Invoke) {
        val args = invoke.parseArgs(ReadArgs::class.java)
        answer(invoke) { Health.read(ctx, (args.days ?: 3).coerceIn(1, 400)) }
    }

    @Command
    fun takePending(invoke: Invoke) {
        answer(invoke) { Queue.list(ctx).mapNotNull { id -> Queue.read(ctx, id)?.let { mapOf("id" to id, "body" to it) } } }
    }

    @Command
    fun ackPending(invoke: Invoke) {
        val args = invoke.parseArgs(AckArgs::class.java)
        args.ids.forEach { Queue.remove(ctx, it) }
        invoke.resolve()
    }

    @Command
    fun saveWorkout(invoke: Invoke) {
        val args = invoke.parseArgs(WorkoutArgs::class.java)
        answer(invoke) {
            val r = Health.save(ctx, args)
            mapOf("saved" to r.saved, "reason" to r.reason)
        }
    }

    // --- Ride images ---------------------------------------------------------------------------

    @Command
    fun saveImage(invoke: Invoke) {
        val args = invoke.parseArgs(ImageArgs::class.java)
        answer(invoke) { RideImage.save(ctx, args.name, args.data) }
    }

    @Command
    fun shareImage(invoke: Invoke) {
        val args = invoke.parseArgs(ImageArgs::class.java)
        answer(invoke) {
            val sheet = RideImage.shareSheet(ctx, args.name, args.data)
            withContext(Dispatchers.Main) { activity.startActivity(sheet) }
        }
    }

    // --- The computer --------------------------------------------------------------------------

    private fun phoneName(): String =
        Settings.Global.getString(activity.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it.isNotBlank() }
            ?: "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"

    /** Android 17 keeps apps off the home network (the computer) until the rider allows Nearby devices. */
    private val networkBlocked get() = Build.VERSION.SDK_INT >= 37 && getPermissionState("localNetwork") != PermissionState.GRANTED

    @PermissionCallback
    private fun localNetworkAnswered(invoke: Invoke) {
        if (networkBlocked) return invoke.reject(NETWORK_DENIED)
        when (invoke.command) {
            "pair" -> pair(invoke)
            "send" -> send(invoke)
            else -> invoke.resolve()
        }
    }

    @Command
    fun pair(invoke: Invoke) {
        if (networkBlocked) return requestPermissionForAlias("localNetwork", invoke, "localNetworkAnswered")
        val args = invoke.parseArgs(PairArgs::class.java)
        answer(invoke) {
            val pairing = Pairing.parse(args.url)
            val reply = Link.send(pairing, "hello", nodes.objectNode().put("name", phoneName()), 8.0)
            reply.path("computer").takeIf { it.isTextual }?.let { pairing.computer = it.asText() }
            PairingStore.save(ctx, pairing)
            mapOf("computer" to pairing.computer)
        }
    }

    @Command
    fun unpair(invoke: Invoke) {
        PairingStore.clear(ctx)
        invoke.resolve()
    }

    @Command
    fun send(invoke: Invoke) {
        // A phone paired before it moved to Android 17 is asked once; syncs run on their own, so
        // after a no they only say what's missing.
        if (networkBlocked && PairingStore.load(ctx) != null) {
            if (prefs.getBoolean(NETWORK_ASKED, false)) return invoke.reject(NETWORK_DENIED)
            prefs.edit().putBoolean(NETWORK_ASKED, true).apply()
            return requestPermissionForAlias("localNetwork", invoke, "localNetworkAnswered")
        }
        val args = invoke.parseArgs(SendArgs::class.java)
        answer(invoke) {
            val pairing = PairingStore.load(ctx) ?: throw LacticError("This phone isn't paired with a computer yet")
            try {
                Link.send(pairing, args.kind, args.body ?: nodes.nullNode(), args.timeout ?: 60.0)
            } finally {
                PairingStore.save(ctx, pairing)
            }
        }
    }

    // --- The rider's API keys (secrets.rs on Android) ----------------------------------------------
    // Called only by the core's Rust (plugins/lactic-phone/src/lib.rs `keys_read` / `keys_write`):
    // neither is in build.rs's command list, so they have no permission and the web layer can't
    // reach them. Answered right away, since Rust is waiting.

    @Command
    fun keysRead(invoke: Invoke) {
        try {
            invoke.resolveObject(mapOf("text" to KeysStore.read(ctx)))
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    @Command
    fun keysWrite(invoke: Invoke) {
        try {
            KeysStore.write(ctx, invoke.parseArgs(KeysArgs::class.java).text)
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    // --- The end of a ride on the computer -----------------------------------------------------

    @Command
    fun scheduleRideEnd(invoke: Invoke) {
        val args = invoke.parseArgs(RideEndArgs::class.java)
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            return requestPermissionForAlias("notifications", invoke, "notificationsAnswered")
        }
        RideEnd.schedule(ctx, args)
        invoke.resolve()
    }

    @PermissionCallback
    private fun notificationsAnswered(invoke: Invoke) {
        // Scheduled either way: without permission it just doesn't show.
        RideEnd.schedule(ctx, invoke.parseArgs(RideEndArgs::class.java))
        invoke.resolve()
    }

    @Command
    fun cancelRideEnd(invoke: Invoke) {
        RideEnd.cancel(ctx)
        invoke.resolve()
    }

    // --- The ride on the lock screen (RideLive.kt) ----------------------------------------------

    @Command
    fun rideActivity(invoke: Invoke) {
        val args = invoke.parseArgs(RideActivityArgs::class.java)
        // Asked once: without permission the ride still runs, just without the notification.
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED && !prefs.getBoolean(RIDE_ASKED, false)) {
            prefs.edit().putBoolean(RIDE_ASKED, true).apply()
            return requestPermissionForAlias("notifications", invoke, "rideNotificationsAnswered")
        }
        showRide(invoke, args.json)
    }

    @PermissionCallback
    private fun rideNotificationsAnswered(invoke: Invoke) {
        showRide(invoke, invoke.parseArgs(RideActivityArgs::class.java).json)
    }

    private fun showRide(invoke: Invoke, json: String) {
        try {
            RideLiveService.show(ctx, json)
            floatingWindow(try { fit.lactic.phone.json.readTree(json).path("phase").asText() } catch (e: Exception) { "" })
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    @Command
    fun endRideActivity(invoke: Invoke) {
        RideLiveService.end(invoke.parseArgs(EndRideActivityArgs::class.java).linger)
        floatingWindow(null)
        invoke.resolve()
    }

    private var floatingPhase: String? = null

    /**
     * The floating ride window: while a ride is under way, leaving Lactic shrinks it into picture in
     * picture (the web view draws the compact ride, src/phone/pip-ride.tsx), with Pause and Skip.
     * Android 12 and newer; off again once the ride ends.
     */
    private fun floatingWindow(phase: String?) {
        val live = phase == "riding" || phase == "paused"
        val key = if (live) phase else null
        if (key == floatingPhase || Build.VERSION.SDK_INT < 31) return
        floatingPhase = key
        activity.runOnUiThread { setFloating(live, phase) }
    }

    @androidx.annotation.RequiresApi(31)
    private fun setFloating(live: Boolean, phase: String?) {
        try {
            val b = PictureInPictureParams.Builder()
                .setAspectRatio(Rational(2, 1))
                .setAutoEnterEnabled(live)
                .setSeamlessResizeEnabled(false)
            fun action(icon: Int, title: String, name: String, code: Int): RemoteAction {
                val intent = Intent(ctx, RideLiveReceiver::class.java).setAction(RideLiveService.PRESS).putExtra("name", name).putExtra("args", "[]")
                val pending = PendingIntent.getBroadcast(ctx, code, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                return RemoteAction(Icon.createWithResource(ctx, icon), title, title, pending)
            }
            b.setActions(
                if (!live) emptyList()
                else listOf(
                    if (phase == "paused") action(android.R.drawable.ic_media_play, "Resume", "onPlayPause", 31)
                    else action(android.R.drawable.ic_media_pause, "Pause", "onPlayPause", 31),
                    action(android.R.drawable.ic_media_next, "Skip", "onSkip", 32),
                ),
            )
            activity.setPictureInPictureParams(b.build())
        } catch (e: Exception) {
            // No picture in picture in this build or on this device: the ride notification still shows.
        }
    }

    /** Replaces the waiting interval alerts (IntervalAlerts.kt). Without notification permission they just don't show. */
    @Command
    fun rideAlerts(invoke: Invoke) {
        val args = invoke.parseArgs(RideAlertsArgs::class.java)
        IntervalAlerts.replace(ctx, args.alerts, args.mode)
        invoke.resolve()
    }

    // --- Morning and evening notifications (DailyNotices.kt) ------------------------------------

    @Command
    fun dailyNotices(invoke: Invoke) {
        DailyNotices.replace(ctx, invoke.parseArgs(DailyNoticesArgs::class.java).notices)
        invoke.resolve()
    }

    @Command
    fun noticesPermission(invoke: Invoke) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            return requestPermissionForAlias("notifications", invoke, "noticesAnswered")
        }
        noticesAnswered(invoke)
    }

    @PermissionCallback
    private fun noticesAnswered(invoke: Invoke) {
        invoke.resolveObject(mapOf("allowed" to NotificationManagerCompat.from(ctx).areNotificationsEnabled()))
    }

    @Command
    fun dailyTapped(invoke: Invoke) {
        var tapped = prefs.getBoolean(DailyNotices.TAPPED, false)
        val launch = activity.intent
        if (launch?.getBooleanExtra(DailyNotices.OPEN_EXTRA, false) == true) {
            tapped = true
            launch.removeExtra(DailyNotices.OPEN_EXTRA)
        }
        prefs.edit().putBoolean(DailyNotices.TAPPED, false).apply()
        invoke.resolveObject(mapOf("tapped" to tapped))
    }

    override fun onNewIntent(intent: Intent) {
        if (intent.getBooleanExtra(DailyNotices.OPEN_EXTRA, false)) prefs.edit().putBoolean(DailyNotices.TAPPED, true).apply()
    }

    /** A button on the notification for the phone's own ride: the web view's ride player runs it. */
    fun rideControl(name: String, argsJson: String) {
        val payload = nodes.objectNode().put("name", name)
        payload.set<JsonNode>("args", try { json.readTree(argsJson) } catch (e: Exception) { nodes.arrayNode() })
        triggerObject("rideControl", payload)
    }

    // --- Screen, sign-in, widgets ---------------------------------------------------------------

    /** Keeps the screen on while a ride is showing. */
    @Command
    fun keepAwake(invoke: Invoke) {
        val on = invoke.parseArgs(OnArgs::class.java).on
        activity.runOnUiThread {
            val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            if (on) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
            invoke.resolve()
        }
    }

    /** A course file shared into the app (RouteFile.kt), once; empty when there's none. */
    @Command
    fun routeFileTake(invoke: Invoke) {
        val file = RouteInbox.take()
        invoke.resolveObject(if (file == null) emptyMap<String, String>() else mapOf("name" to file.first, "data" to file.second))
    }

    @Command
    fun webAuth(invoke: Invoke) {
        val args = invoke.parseArgs(WebAuthArgs::class.java)
        activity.runOnUiThread { WebAuth.start(activity, invoke, args.url) }
    }

    /** No home screen widgets on Android yet. */
    @Command
    fun saveWidget(invoke: Invoke) = invoke.resolve()

    /** Rides are written once (saveWorkout skips ones already there), so there are no copies to remove. */
    @Command
    fun removeDuplicateWorkouts(invoke: Invoke) = invoke.resolveObject(mapOf("removed" to 0))

    // --- Bluetooth -----------------------------------------------------------------------------

    private val bleAlias get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) "bluetooth" else "bluetoothLegacy"

    /** Runs `then` once Nearby devices (or, before Android 12, location) is allowed; asks first if needed. */
    private fun withBluetooth(invoke: Invoke, then: () -> Unit) {
        if (getPermissionState(bleAlias) == PermissionState.GRANTED) return then()
        requestPermissionForAlias(bleAlias, invoke, "bluetoothAnswered")
    }

    @PermissionCallback
    private fun bluetoothAnswered(invoke: Invoke) {
        if (getPermissionState(bleAlias) != PermissionState.GRANTED) {
            return invoke.reject("Lactic needs the Nearby devices permission to find your trainer and sensors. Allow it in Settings → Apps → Lactic → Permissions.")
        }
        when (invoke.command) {
            "bleScan" -> bleScan(invoke)
            "bleConnect" -> bleConnect(invoke)
            else -> invoke.resolve()
        }
    }

    @Command
    fun bleAvailable(invoke: Invoke) {
        val (ok, reason) = ble.availability()
        invoke.resolveObject(mapOf("available" to ok, "reason" to reason))
    }

    @Command
    fun bleScan(invoke: Invoke) = withBluetooth(invoke) { answer(invoke) { ble.scan() } }

    @Command
    fun bleStopScan(invoke: Invoke) = answer(invoke) { ble.stopScan() }

    @Command
    fun bleConnect(invoke: Invoke) = withBluetooth(invoke) {
        val args = invoke.parseArgs(BleIdArgs::class.java)
        answer(invoke) { ble.connect(args.id) }
    }

    @Command
    fun bleDisconnect(invoke: Invoke) {
        val args = invoke.parseArgs(BleIdArgs::class.java)
        answer(invoke) { ble.disconnect(args.id) }
    }

    @Command
    fun bleSubscribe(invoke: Invoke) {
        val a = invoke.parseArgs(BleCharArgs::class.java)
        answer(invoke) { ble.subscribe(a.id, a.service, a.characteristic, a.on) }
    }

    @Command
    fun bleWrite(invoke: Invoke) {
        val a = invoke.parseArgs(BleCharArgs::class.java)
        answer(invoke) { ble.write(a.id, a.service, a.characteristic, (a.value ?: emptyList()).map { it.toByte() }.toByteArray(), a.withResponse) }
    }

    @Command
    fun bleRead(invoke: Invoke) {
        val a = invoke.parseArgs(BleCharArgs::class.java)
        answer(invoke) { ble.read(a.id, a.service, a.characteristic).map { it.toInt() and 0xff } }
    }

    override fun onDestroy(activity: androidx.appcompat.app.AppCompatActivity) {
        ble.closeAll()
        if (current === this) current = null
    }
}
