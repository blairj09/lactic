// A course file (GPX, TCX or FIT) shared into Lactic to ride as a virtual route: Share or Open with
// from Files, a mail app, the browser or a route app. RouteFileActivity reads it (the address is a
// content:// one only this side can open), keeps it here and brings Lactic to the front; the web
// layer takes it through the core's route_file_take (src-tauri/src/route_inbox.rs), keeps it as one
// of the rider's routes and opens Ride on it.

package fit.lactic.phone

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Base64
import android.widget.Toast

object RouteInbox {
    /** Bigger than any real course file (src-tauri/src/route_inbox.rs MAX_BYTES). */
    private const val MAX_BYTES = 30L * 1024 * 1024

    @Volatile
    private var pending: Pair<String, String>? = null

    /** The waiting file's name and bytes (base64), once. */
    fun take(): Pair<String, String>? {
        val p = pending
        pending = null
        return p
    }

    /** Reads the shared file. Null with a reason when it can't be used. */
    fun read(activity: Activity, uri: Uri): String? {
        val resolver = activity.contentResolver
        var name: String? = null
        var size = -1L
        try {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    name = c.getString(0)
                    if (!c.isNull(1)) size = c.getLong(1)
                }
            }
        } catch (e: Exception) {
            // Some apps share addresses that can't be asked about; the bytes still read.
        }
        if (size > MAX_BYTES) return "That file is too big to be a course."
        val bytes = try {
            resolver.openInputStream(uri)?.use { it.readBytes() }
        } catch (e: Exception) {
            null
        } ?: return "Lactic couldn't open that file."
        if (bytes.size > MAX_BYTES) return "That file is too big to be a course."
        val fileName = name ?: uri.lastPathSegment?.substringAfterLast('/') ?: "Route.gpx"
        pending = fileName to Base64.encodeToString(bytes, Base64.NO_WRAP)
        return null
    }
}

/** Opened by Share or Open with for a course file: keeps it and brings Lactic back. */
class RouteFileActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val uri: Uri? = when (intent?.action) {
            Intent.ACTION_SEND ->
                if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                else @Suppress("DEPRECATION") (intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
            else -> intent?.data
        }
        val problem = if (uri == null) "Lactic couldn't open that file." else RouteInbox.read(this, uri)
        if (problem != null) Toast.makeText(this, problem, Toast.LENGTH_LONG).show()
        packageManager.getLaunchIntentForPackage(packageName)?.let {
            startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
        }
        finish()
    }
}
