// Course files shared into the phone app to ride as a virtual route: "Open in Lactic" or the share
// sheet on an iPhone (Info.ios.plist declares GPX, TCX and FIT), Share or Open with on Android
// (the phone plugin's RouteFileActivity). The file waits here until the web layer takes it
// (src/routes/inbox.ts keeps it as one of the rider's routes and opens Ride on it); a window that's
// already running hears `lactic:route-file`.
//
// On an iPhone the system copies the file into the app's Documents/Inbox and opens the app with its
// file:// URL (tao's RunEvent::Opened). On Android the file comes as a content:// address only
// Kotlin can read, so it waits in the plugin instead and `route_file_take` asks there.

use serde::Serialize;
#[cfg(target_os = "ios")]
use std::sync::Mutex;

/// A shared file: its name and bytes (base64).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct RouteFile {
    pub name: String,
    pub data: String,
}

/// Bigger than any real course file (a whole-day ride's GPX is a few MB).
pub const MAX_BYTES: u64 = 30 * 1024 * 1024;

/// Whether a file's name looks like a course file Lactic rides.
pub fn is_course_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    [".gpx", ".tcx", ".fit"].iter().any(|ext| lower.ends_with(ext))
}

#[cfg(target_os = "ios")]
static PENDING: Mutex<Option<RouteFile>> = Mutex::new(None);

/// iPhone: the URLs the app was opened with. Keeps the last course file and tells the window.
#[cfg(target_os = "ios")]
pub fn receive(app: &tauri::AppHandle, urls: Vec<tauri::Url>) {
    use base64::Engine;
    use tauri::Emitter;
    let mut got = None;
    for url in urls.into_iter().filter(|u| u.scheme() == "file") {
        let Ok(path) = url.to_file_path() else { continue };
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        if !is_course_name(&name) || std::fs::metadata(&path).map(|m| m.len() > MAX_BYTES).unwrap_or(true) {
            continue;
        }
        let Ok(bytes) = std::fs::read(&path) else { continue };
        // The system's copy in Documents/Inbox is ours to tidy; the route is kept in the database.
        if path.components().any(|c| c.as_os_str() == "Inbox") {
            let _ = std::fs::remove_file(&path);
        }
        got = Some(RouteFile { name, data: base64::engine::general_purpose::STANDARD.encode(bytes) });
    }
    if let Some(file) = got {
        *PENDING.lock().unwrap() = Some(file);
        let _ = app.emit("lactic:route-file", ());
    }
}

/// The course file waiting to be kept as a route, once. None on computers (files open from the Ride screen there).
#[tauri::command]
pub async fn route_file_take() -> Result<Option<RouteFile>, String> {
    #[cfg(target_os = "ios")]
    return Ok(PENDING.lock().unwrap().take());
    #[cfg(target_os = "android")]
    return tauri_plugin_lactic_phone::route_file_take().map(|f| f.map(|(name, data)| RouteFile { name, data }));
    #[cfg(not(mobile))]
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::is_course_name;

    #[test]
    fn knows_course_files() {
        assert!(is_course_name("Emigration_Canyon.gpx"));
        assert!(is_course_name("ride.FIT"));
        assert!(is_course_name("course.tcx"));
        assert!(!is_course_name("notes.txt"));
        assert!(!is_course_name("gpx"));
    }
}
