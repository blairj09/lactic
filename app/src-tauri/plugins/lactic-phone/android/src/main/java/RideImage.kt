// The picture of a ride from Share image (src/share): into the phone's photos, or to the share sheet.

package fit.lactic.phone

import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File

/** Its own class, so it can't clash with another FileProvider in the merged manifest. */
class RideImageProvider : FileProvider()

object RideImage {
    private const val PNG = "image/png"

    private fun decode(data: String): ByteArray = Base64.decode(data, Base64.DEFAULT)

    /** Adds the picture to Pictures/Lactic, where the gallery and Strava's photo picker see it. */
    fun save(ctx: Context, name: String, data: String) {
        // Older Androids need a storage permission for this; their share sheet can save it instead.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw LacticError("This version of Android can't save it from here. Use Share instead.")
        val bytes = decode(data)
        val photos = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, PNG)
            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Lactic")
            // Hidden from other apps until it's all there.
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val uri = ctx.contentResolver.insert(photos, values) ?: throw LacticError("The image couldn't be saved")
        try {
            (ctx.contentResolver.openOutputStream(uri) ?: throw LacticError("The image couldn't be saved")).use { it.write(bytes) }
            ctx.contentResolver.update(uri, ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            ctx.contentResolver.delete(uri, null, null)
            throw e
        }
    }

    /** The share sheet for the picture. Only the latest one is kept, in the app's cache. */
    fun shareSheet(ctx: Context, name: String, data: String): Intent {
        val folder = File(ctx.cacheDir, "ride-image")
        folder.deleteRecursively()
        folder.mkdirs()
        val file = File(folder, File(name).name)
        file.writeBytes(decode(data))
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.rideimage", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = PNG
            putExtra(Intent.EXTRA_STREAM, uri)
            // The clip carries the permission to read it, and gives the sheet its preview.
            clipData = ClipData.newUri(ctx.contentResolver, name, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return Intent.createChooser(send, null)
    }
}
