// Lactic's native core. The app's screens are web code (src/); this crate gives them what a
// browser can't: the SQLite database, the keychain, Bluetooth, HTTP without CORS, files, a native
// ride overlay and the MCP server for external AI coaches.

#[cfg(desktop)]
pub mod apps;
#[cfg(desktop)]
pub mod beacon;
// On Android, Bluetooth is the phone plugin's (Kotlin, plugins/lactic-phone/android): the same
// commands answer there with a pointer to it.
#[cfg_attr(target_os = "android", path = "ble_android.rs")]
pub mod ble;
pub mod db;
pub mod files;
pub mod garmin;
pub mod handoff;
#[cfg(desktop)]
pub mod mcp;
pub mod net;
pub mod openrouter;
#[cfg(desktop)]
pub mod phone;
pub mod route_inbox;
pub mod secrets;
pub mod strava;
pub mod sync;
#[cfg(desktop)]
pub mod window;

#[cfg(desktop)]
use std::sync::Arc;
use std::sync::OnceLock;
use tauri::Manager;

/// The bundle identifier of the released app. Preview builds (tauri.preview.conf.json) are
/// "fit.lactic.preview": their own app, data folder, keychain item and Claude Desktop entry, so
/// testing a build never touches the rider's real Lactic.
pub const RELEASE_IDENTIFIER: &str = "fit.lactic.app";
static IDENTIFIER: OnceLock<String> = OnceLock::new();

/// This build's bundle identifier (also the name of its data folder and keychain service).
pub fn identifier() -> &'static str {
    IDENTIFIER.get().map(String::as_str).unwrap_or(RELEASE_IDENTIFIER)
}

/// The bundle identifier of Lactic Modular (tauri.modular.conf.json): the testing build of the
/// modular-ui branch, kept apart from both Lactic and Lactic Preview.
pub const MODULAR_IDENTIFIER: &str = "fit.lactic.modular";

/// A testing build (Lactic Preview or Lactic Modular), not a release.
pub fn is_preview() -> bool {
    identifier() != RELEASE_IDENTIFIER
}

/// Lactic Modular: needs its own ports and Claude Desktop entry so it can run beside Lactic Preview.
pub fn is_modular() -> bool {
    identifier() == MODULAR_IDENTIFIER
}

#[tauri::command]
fn app_info(app: tauri::AppHandle) -> serde_json::Value {
    serde_json::json!({
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "osVersion": os_info::get().version().to_string(),
        "dataDir": app.path().app_data_dir().ok().map(|p| p.to_string_lossy().into_owned()),
        "preview": is_preview(),
        "modular": is_modular(),
        "mobile": cfg!(mobile),
    })
}

/// The Mac's standard menus, plus Lactic → Check for Updates… under About (src/updates/).
/// Windows and Linux have no menu bar; there it's in Settings → About.
#[cfg(target_os = "macos")]
fn app_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    let handle = app.handle();
    let menu = Menu::default(handle)?;
    if let Some(app_submenu) = menu.items()?.first().and_then(|item| item.as_submenu().cloned()) {
        let check = MenuItem::with_id(handle, "check-updates", "Check for Updates…", true, None::<&str>)?;
        app_submenu.insert(&check, 1)?;
    }
    app.set_menu(menu)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let _ = IDENTIFIER.set(context.config().identifier.clone());
    // `lactic --mcp` is the stdio bridge an AI app (Claude Desktop, ChatGPT...) launches to reach
    // the coach tools of the running app. Anything else opens the app.
    #[cfg(desktop)]
    if std::env::args().any(|a| a == "--mcp") {
        mcp::run_stdio_bridge();
        return;
    }
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        // lactic:// links (src/handoff.rs). Registered after single-instance, so on Windows and
        // Linux a link opened while Lactic runs reaches this copy instead of starting a second one.
        .plugin(tauri_plugin_deep_link::init())
        // Updates: the app checks GitHub Releases' latest.json, downloads the signed build for
        // this computer, installs it and restarts (src/updates/). Signed with the release key;
        // the public half is in tauri.conf.json. (The iPhone app updates through the App Store.)
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // With the menu bar icon on (start with Zwift), closing the window hides it instead, so
        // Lactic is still running when Zwift opens.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && apps::keeps_running() {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .on_menu_event(|app, event| {
            if event.id() == "check-updates" {
                use tauri::Emitter;
                let _ = app.emit_to("main", "lactic:check-updates", ());
            }
        });
    // The phone apps: Apple Health or Health Connect, the pairing key and the encrypted link to the
    // computer (plugins/lactic-phone), and the camera for the pairing QR code.
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_barcode_scanner::init()).plugin(tauri_plugin_lactic_phone::init());
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app_menu(app)?;
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            files::set_data_dir(&data_dir);
            let db = db::Db::open(data_dir.join("lactic.db")).map_err(|e| e.to_string())?;
            app.manage(db);
            app.manage(secrets::Secrets::new(data_dir.clone()));
            app.manage(net::Net::new());
            app.manage(ble::Ble::default());
            #[cfg(desktop)]
            {
                let mcp = Arc::new(mcp::Mcp::default());
                app.manage(mcp.clone());
                app.manage(Arc::new(phone::Phone::new(&data_dir)));
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(mcp::start(handle, mcp, data_dir));
                tauri::async_runtime::spawn(phone::start(app.handle().clone()));
                use tauri_plugin_deep_link::DeepLinkExt;
                // Windows and Linux builds that weren't installed (dev, AppImage) register the scheme now.
                #[cfg(any(windows, target_os = "linux"))]
                let _ = app.deep_link().register_all();
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    handoff::receive(app.handle(), urls.into_iter().map(|u| u.to_string()));
                }
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| handoff::receive(&handle, event.urls().into_iter().map(|u| u.to_string())));
            }
            Ok(())
        });
    #[cfg(desktop)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        app_info,
        handoff::handoff_take,
        route_inbox::route_file_take,
        db::db_select,
        db::db_execute,
        db::db_script,
        db::db_batch,
        db::db_path,
        db::db_backup,
        db::db_restore,
        db::db_forget_previous,
        sync::sync_prepare,
        sync::sync_outgoing,
        sync::sync_incoming,
        sync::sync_forget,
        sync::sync_keep,
        secrets::secret_set,
        secrets::secret_delete,
        secrets::secret_rebind,
        secrets::secret_status,
        secrets::secrets_offer,
        secrets::secrets_give,
        secrets::secrets_take,
        net::http_request,
        net::http_stream,
        net::http_cancel,
        openrouter::openrouter_connect,
        openrouter::openrouter_cancel,
        openrouter::openrouter_begin,
        openrouter::openrouter_finish,
        strava::strava_connect,
        strava::strava_finish,
        strava::strava_refresh,
        strava::strava_disconnect,
        garmin::garmin_connect,
        garmin::garmin_disconnect,
        garmin::garmin_upload,
        garmin::garmin_activities,
        garmin::garmin_rename,
        ble::ble_available,
        ble::ble_scan,
        ble::ble_stop_scan,
        ble::ble_connect,
        ble::ble_disconnect,
        ble::ble_subscribe,
        ble::ble_write,
        ble::ble_read,
        ble::ble_is_connected,
        files::folder_list,
        files::folder_ensure,
        files::file_read_text,
        files::file_read_base64,
        files::file_write_text,
        files::file_write_base64,
        files::file_move_into,
        files::icloud_drive,
        files::home_dir,
        window::overlay_open,
        apps::training_app_open,
        apps::menu_bar_set,
        window::overlay_close,
        window::overlay_back,
        window::overlay_support,
        mcp::mcp_respond,
        mcp::mcp_set_enabled,
        mcp::mcp_save_offline,
        mcp::mcp_listening,
        mcp::mcp_show_main,
        mcp::mcp_setup,
        mcp::mcp_install_claude,
        phone::phone_status,
        phone::phone_pair_start,
        phone::phone_pair_cancel,
        phone::phone_forget,
        phone::phone_respond,
        beacon::ride_beacon,
        beacon::ride_beacon_nudge,
    ]);
    #[cfg(mobile)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        app_info,
        handoff::handoff_take,
        route_inbox::route_file_take,
        db::db_select,
        db::db_execute,
        db::db_script,
        db::db_batch,
        db::db_path,
        db::db_backup,
        db::db_restore,
        db::db_forget_previous,
        sync::sync_prepare,
        sync::sync_outgoing,
        sync::sync_incoming,
        sync::sync_forget,
        sync::sync_keep,
        secrets::secret_set,
        secrets::secret_delete,
        secrets::secret_rebind,
        secrets::secret_status,
        secrets::secrets_offer,
        secrets::secrets_give,
        secrets::secrets_take,
        net::http_request,
        net::http_stream,
        net::http_cancel,
        openrouter::openrouter_connect,
        openrouter::openrouter_cancel,
        openrouter::openrouter_begin,
        openrouter::openrouter_finish,
        strava::strava_connect,
        strava::strava_finish,
        strava::strava_refresh,
        strava::strava_disconnect,
        garmin::garmin_connect,
        garmin::garmin_disconnect,
        garmin::garmin_upload,
        garmin::garmin_activities,
        garmin::garmin_rename,
        ble::ble_available,
        ble::ble_scan,
        ble::ble_stop_scan,
        ble::ble_connect,
        ble::ble_disconnect,
        ble::ble_subscribe,
        ble::ble_write,
        ble::ble_read,
        ble::ble_is_connected,
        files::folder_list,
        files::folder_ensure,
        files::file_read_text,
        files::file_read_base64,
        files::file_write_text,
        files::file_write_base64,
        files::file_move_into,
        files::icloud_drive,
        files::home_dir,
    ]);
    builder
        .build(context)
        .expect("error while building Lactic")
        .run(|_app, _event| {
            // A GPX, TCX or FIT file shared into the iPhone app (src/route_inbox.rs).
            #[cfg(target_os = "ios")]
            if let tauri::RunEvent::Opened { urls } = _event {
                route_inbox::receive(_app, urls);
                return;
            }
            // Clicking Lactic in the Dock brings back a window hidden behind the menu bar icon.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { has_visible_windows: false, .. } = _event {
                apps::show_main(_app);
            }
        });
}
