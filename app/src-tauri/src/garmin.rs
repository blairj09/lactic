// Garmin Connect: rides recorded in Lactic are uploaded to the rider's Garmin Connect.
//
// Garmin has no public API for adding activities to someone's account, so this uses the sign-in
// and upload calls that Garmin Connect's own mobile app makes, as python-garminconnect does
// (https://github.com/cyberjunky/python-garminconnect). Garmin can change or block them without
// notice; the rider is told so in Settings.
//
// Sign-in: Garmin's own sign-in page opens in a Lactic window, so the rider types their password
// and any two-step code into Garmin's page and Lactic never sees either. It's the sign-in of
// Garmin Connect's website: when it sends the window on to connect.garmin.com with a sign-in
// ticket, the window closes and the ticket is swapped for tokens at Garmin's token service. The tokens live in the keychain and never
// reach the web layer: every Garmin call goes through the commands here.
//
// Connecting happens on a computer only. The computer uploads, including rides a paired phone
// records (src/integrations/garmin.ts), so the tokens don't follow the rider to the phone.

use crate::net::Net;
use crate::secrets::Secrets;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

/// The access token.
const ACCESS: &str = "garmin";
const REFRESH: &str = "garmin.refresh";
const EXPIRES: &str = "garmin.expires";
/// The token service client the access token was issued to; refreshes must name the same one.
const CLIENT: &str = "garmin.client";
/// Every keychain entry this module writes.
const KEYS: &[&str] = &[ACCESS, REFRESH, EXPIRES, CLIENT];

const SSO: &str = "https://sso.garmin.com";
/// The Garmin Connect website's sign-in client and the address its tickets are issued for. The
/// mobile apps' sign-in page hands its ticket to the app through a channel only the app has, so
/// it can't finish in a Lactic window.
const SSO_CLIENT: &str = "GarminConnect";
const SERVICE: &str = "https://connect.garmin.com/app";
const TOKEN_URL: &str = "https://diauth.garmin.com/di-oauth2-service/oauth/token";
const TICKET_GRANT: &str = "https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket";
/// Token service clients of the Garmin Connect mobile apps, newest first. Garmin retires old ones,
/// so each is tried in turn.
const TOKEN_CLIENTS: &[&str] = &[
    "GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2",
    "GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4",
    "GARMIN_CONNECT_MOBILE_ANDROID_DI",
    "GARMIN_CONNECT_MOBILE_IOS_DI",
];
const API: &str = "https://connectapi.garmin.com";
/// Refresh when the access token has less than this left.
const REFRESH_BEFORE_SECS: u64 = 900;
/// How long the sign-in window may stay open.
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(600);
const SIGN_IN_WINDOW: &str = "garmin-sign-in";

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The headers Garmin Connect's Android app sends, which Garmin's API expects with its tokens.
fn app_headers(b: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    b.header("User-Agent", "GCM-Android-5.23")
        .header("X-Garmin-User-Agent", "com.garmin.android.apps.connectmobile/5.23; ; Google/sdk_gphone64_arm64/google; Android/33; Dalvik/2.1.0")
        .header("X-Garmin-Paired-App-Version", "10861")
        .header("X-Garmin-Client-Platform", "Android")
        .header("X-App-Ver", "10861")
        .header("X-Lang", "en")
        .header("X-GCExperience", "GC5")
        .header("Accept-Language", "en-US,en;q=0.9")
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connected {
    display_name: String,
    full_name: String,
}

fn save(secrets: &Secrets, t: &Tokens, client: &str) -> Result<(), String> {
    secrets.set(ACCESS, &t.access_token)?;
    if let Some(r) = &t.refresh_token {
        secrets.set(REFRESH, r)?;
    }
    // Without an expiry, refresh before every use rather than send a dead token.
    secrets.set(EXPIRES, &(now() + t.expires_in.unwrap_or(0)).to_string())?;
    secrets.set(CLIENT, client)
}

/// The sign-in ticket in the address Garmin sends the window to once the rider is signed in.
pub(crate) fn ticket_in(url: &str) -> Option<String> {
    let rest = url.strip_prefix(SERVICE)?;
    let query = rest.split_once('?')?.1;
    query
        .split('&')
        .filter_map(|p| p.split_once('='))
        .find(|(k, _)| *k == "ticket")
        .map(|(_, v)| crate::strava::decode(v))
        .filter(|t| t.starts_with("ST-"))
}

/// Opens Garmin's sign-in page in its own window and waits for the ticket it ends with.
#[cfg(desktop)]
async fn sign_in(app: &tauri::AppHandle) -> Result<String, String> {
    use std::sync::Mutex;
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

    if let Some(open) = app.get_webview_window(SIGN_IN_WINDOW) {
        let _ = open.destroy();
    }
    let url = format!("{SSO}/portal/sso/en-US/sign-in?clientId={SSO_CLIENT}&service={}", SERVICE.replace(':', "%3A").replace('/', "%2F"));
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<String, String>>();
    let tx = std::sync::Arc::new(Mutex::new(Some(tx)));
    let send = {
        let tx = tx.clone();
        move |r: Result<String, String>| {
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(r);
            }
        }
    };
    let on_ticket = send.clone();
    let window = WebviewWindowBuilder::new(app, SIGN_IN_WINDOW, WebviewUrl::External(url.parse().map_err(|_| "Bad sign-in address")?))
        .title("Sign in to Garmin Connect")
        .inner_size(460.0, 720.0)
        // Garmin's page styles only part of itself for dark mode, leaving white labels on white.
        .theme(Some(tauri::Theme::Light))
        // A fresh session each time: no Garmin cookies stay behind in Lactic.
        .incognito(true)
        .on_navigation(move |u| {
            // Where the sign-in goes, without the query (it can hold the ticket), for the log.
            eprintln!("Garmin sign-in: {}://{}{}", u.scheme(), u.host_str().unwrap_or(""), u.path());
            if !u.as_str().starts_with(SERVICE) {
                return true;
            }
            on_ticket(ticket_in(u.as_str()).ok_or_else(|| "Garmin didn't finish the sign-in. Try again.".to_string()));
            false
        })
        .build()
        .map_err(|e| format!("Couldn't open Garmin's sign-in: {e}"))?;
    let on_close = send.clone();
    window.on_window_event(move |e| {
        if matches!(e, WindowEvent::Destroyed) {
            on_close(Err("The Garmin sign-in window was closed.".into()));
        }
    });
    let result = tokio::time::timeout(SIGN_IN_TIMEOUT, rx).await;
    let _ = window.destroy();
    match result {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => Err("The Garmin sign-in window was closed.".into()),
        Err(_) => Err("Garmin sign-in timed out. Try again.".into()),
    }
}

#[cfg(mobile)]
async fn sign_in(_app: &tauri::AppHandle) -> Result<String, String> {
    Err("Garmin Connect connects in Lactic on your computer.".into())
}

/// A POST to Garmin's token service on behalf of one of the mobile apps' clients.
async fn token_post(net: &Net, client: &str, form: &[(&str, &str)]) -> Result<reqwest::Response, String> {
    app_headers(net.client.post(TOKEN_URL))
        .basic_auth(client, Some(""))
        .header("Accept", "application/json")
        .form(form)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|e| format!("Couldn't reach Garmin: {e}"))
}

/// Swaps a sign-in ticket for tokens, trying each mobile app client until one is accepted.
async fn exchange(net: &Net, secrets: &Secrets, ticket: &str) -> Result<(), String> {
    let mut last = String::from("Garmin didn't accept the sign-in.");
    for client in TOKEN_CLIENTS {
        let res = token_post(net, client, &[("client_id", client), ("service_ticket", ticket), ("grant_type", TICKET_GRANT), ("service_url", SERVICE)]).await?;
        let status = res.status();
        if status.as_u16() == 429 {
            return Err("Garmin is turning sign-ins away for now. Try again in a while.".into());
        }
        if !status.is_success() {
            last = format!("Garmin didn't accept the sign-in ({status}).");
            continue;
        }
        let tokens: Tokens = res.json().await.map_err(|_| "Garmin sent something unexpected".to_string())?;
        return save(secrets, &tokens, client);
    }
    Err(last)
}

/// Makes sure the saved access token has at least a quarter hour left. An error starting
/// "reconnect:" means the rider has to sign in again.
async fn fresh(net: &Net, secrets: &Secrets) -> Result<String, String> {
    let (Some(access), Some(client)) = (secrets.get(ACCESS), secrets.get(CLIENT)) else {
        return Err("reconnect: Garmin Connect isn't connected.".into());
    };
    let expires: u64 = secrets.get(EXPIRES).and_then(|v| v.parse().ok()).unwrap_or(0);
    if expires > now() + REFRESH_BEFORE_SECS {
        return Ok(access);
    }
    refresh(net, secrets, &client).await
}

async fn refresh(net: &Net, secrets: &Secrets, client: &str) -> Result<String, String> {
    let Some(token) = secrets.get(REFRESH) else { return Err("reconnect: Garmin Connect signed Lactic out.".into()) };
    let res = token_post(net, client, &[("grant_type", "refresh_token"), ("client_id", client), ("refresh_token", &token)]).await?;
    let status = res.status();
    if matches!(status.as_u16(), 400 | 401 | 403) {
        return Err("reconnect: Garmin Connect signed Lactic out.".into());
    }
    if !status.is_success() {
        return Err(format!("Garmin didn't renew the sign-in ({status}). It's tried again later."));
    }
    let tokens: Tokens = res.json().await.map_err(|_| "Garmin sent something unexpected".to_string())?;
    save(secrets, &tokens, client)?;
    Ok(tokens.access_token)
}

/// One call to Garmin's API with the rider's token. A 401 renews the token once and tries again.
async fn call(net: &Net, secrets: &Secrets, make: impl Fn(&reqwest::Client) -> reqwest::RequestBuilder) -> Result<reqwest::Response, String> {
    let mut token = fresh(net, secrets).await?;
    for attempt in 0..2 {
        let req = app_headers(make(&net.client)).bearer_auth(&token).timeout(Duration::from_secs(60)).build().map_err(|e| e.to_string())?;
        // What was asked and how long Garmin took, for the log (the path holds no secrets).
        let label = format!("{} {}", req.method(), req.url().path());
        let started = std::time::Instant::now();
        let res = net.client.execute(req).await.map_err(|e| format!("Couldn't reach Garmin Connect: {e}"))?;
        eprintln!("Garmin Connect: {label} → {} in {} ms", res.status().as_u16(), started.elapsed().as_millis());
        if res.status().as_u16() != 401 {
            return Ok(res);
        }
        if attempt == 0 {
            let client = secrets.get(CLIENT).ok_or("reconnect: Garmin Connect isn't connected.")?;
            token = refresh(net, secrets, &client).await?;
        }
    }
    Err("reconnect: Garmin Connect signed Lactic out.".into())
}

/// Opens Garmin's sign-in and keeps the tokens once the rider has signed in.
#[tauri::command]
pub async fn garmin_connect(app: tauri::AppHandle, net: State<'_, Net>, secrets: State<'_, Secrets>) -> Result<Connected, String> {
    let ticket = sign_in(&app).await?;
    exchange(&net, &secrets, &ticket).await?;
    let res = call(&net, &secrets, |c| c.get(format!("{API}/userprofile-service/socialProfile")).header("Accept", "application/json")).await?;
    let profile: serde_json::Value = res.json().await.unwrap_or_default();
    let text = |k: &str| profile.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
    Ok(Connected { display_name: text("displayName"), full_name: text("fullName") })
}

/// Forgets the tokens. Garmin has no way to sign an app out, so they're dropped here only.
#[tauri::command]
pub async fn garmin_disconnect(secrets: State<'_, Secrets>) -> Result<(), String> {
    for name in KEYS {
        secrets.delete(name)?;
    }
    Ok(())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Uploaded {
    /// The new activity, when Garmin made it straight away (it can take a few seconds more).
    activity_id: Option<String>,
    /// Garmin already had this file; `activity_id` is the activity it made the first time, when it says.
    duplicate: bool,
}

/// The activity id in Garmin's reply to an upload: `detailedImportResult` lists `successes` (and,
/// for a duplicate, `failures`) whose `internalId` is the activity.
pub(crate) fn read_upload(status: u16, body: &str) -> Result<Uploaded, String> {
    let reply: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
    let result = reply.get("detailedImportResult");
    let first_id = |list: &str| {
        result
            .and_then(|r| r.get(list))
            .and_then(|l| l.as_array())
            .and_then(|l| l.iter().find_map(|i| i.get("internalId")))
            .and_then(|id| id.as_u64().map(|n| n.to_string()).or_else(|| id.as_str().map(String::from)))
    };
    let message = result
        .and_then(|r| r.get("failures"))
        .and_then(|l| l.as_array())
        .and_then(|l| l.iter().find_map(|f| f.get("messages")?.as_array()?.iter().find_map(|m| m.get("content")?.as_str().map(String::from))))
        .unwrap_or_default();
    let duplicate = status == 409 || message.to_ascii_lowercase().contains("duplicate");
    if duplicate {
        return Ok(Uploaded { activity_id: first_id("failures").or_else(|| first_id("successes")), duplicate: true });
    }
    match status {
        200..=299 => Ok(Uploaded { activity_id: first_id("successes"), duplicate: false }),
        412 => Err("consent: Garmin Connect needs your permission to accept uploads. Sign in at connect.garmin.com, allow uploads from other apps when it asks, then try again.".into()),
        429 => Err("Garmin Connect is limiting uploads for now. Rides go on the next try.".into()),
        400..=499 => Err(format!("rejected: {}", if message.is_empty() { format!("Garmin Connect didn't take the ride ({status}).") } else { message })),
        _ => Err(format!("Garmin Connect couldn't take the ride right now ({status}).")),
    }
}

/// Uploads one ride's FIT file.
#[tauri::command]
pub async fn garmin_upload(net: State<'_, Net>, secrets: State<'_, Secrets>, fit_base64: String) -> Result<Uploaded, String> {
    let fit = base64::engine::general_purpose::STANDARD.decode(&fit_base64).map_err(|e| e.to_string())?;
    let boundary = format!("lactic{}", uuid::Uuid::new_v4().simple());
    let mut body = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"ride.fit\"\r\nContent-Type: application/octet-stream\r\n\r\n").into_bytes();
    body.extend_from_slice(&fit);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let res = call(&net, &secrets, |c| {
        c.post(format!("{API}/upload-service/upload"))
            .header("Accept", "application/json")
            .header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
            .body(body.clone())
    })
    .await?;
    let status = res.status().as_u16();
    let text = res.text().await.unwrap_or_default();
    read_upload(status, &text)
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Listed {
    #[serde(rename(deserialize = "activityId"))]
    id: u64,
    /// "YYYY-MM-DD HH:MM:SS" in UTC.
    #[serde(rename(deserialize = "startTimeGMT"))]
    start_gmt: Option<String>,
}

/// The rider's Garmin Connect activities that started between two days ("YYYY-MM-DD"), to find
/// one a ride already became.
#[tauri::command]
pub async fn garmin_activities(net: State<'_, Net>, secrets: State<'_, Secrets>, from: String, to: String) -> Result<Vec<Listed>, String> {
    let day = |d: &str| d.len() == 10 && d.chars().all(|c| c.is_ascii_digit() || c == '-');
    if !day(&from) || !day(&to) {
        return Err("Not a day".into());
    }
    let res = call(&net, &secrets, |c| {
        c.get(format!("{API}/activitylist-service/activities/search/activities"))
            .query(&[("startDate", from.as_str()), ("endDate", to.as_str()), ("start", "0"), ("limit", "100")])
            .header("Accept", "application/json")
    })
    .await?;
    let status = res.status();
    if !status.is_success() {
        return Err(format!("Garmin Connect didn't list your activities ({status})."));
    }
    let list: Vec<serde_json::Value> = res.json().await.map_err(|_| "Garmin sent something unexpected".to_string())?;
    Ok(list.into_iter().filter_map(|v| serde_json::from_value(v).ok()).collect())
}

/// Names an activity (Garmin gives every uploaded indoor ride the same default name otherwise).
#[tauri::command]
pub async fn garmin_rename(net: State<'_, Net>, secrets: State<'_, Secrets>, activity_id: String, name: String) -> Result<(), String> {
    if activity_id.is_empty() || !activity_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Not a Garmin activity".into());
    }
    let payload = serde_json::json!({ "activityId": activity_id.parse::<u64>().map_err(|e| e.to_string())?, "activityName": name });
    let res = call(&net, &secrets, |c| c.put(format!("{API}/activity-service/activity/{activity_id}")).header("Accept", "application/json").json(&payload)).await?;
    let status = res.status();
    if !status.is_success() {
        return Err(format!("Garmin Connect didn't rename the ride ({status})."));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_ticket_garmin_sends_back() {
        assert_eq!(ticket_in("https://connect.garmin.com/app?ticket=ST-0123-abc-cas").as_deref(), Some("ST-0123-abc-cas"));
        assert_eq!(ticket_in("https://connect.garmin.com/app/?x=1&ticket=ST-9%2D9").as_deref(), Some("ST-9-9"));
        assert_eq!(ticket_in("https://connect.garmin.com/app?ticket=nope"), None);
        assert_eq!(ticket_in("https://example.org/app?ticket=ST-1"), None);
    }

    #[test]
    fn reads_a_new_activity() {
        let body = r#"{"detailedImportResult":{"successes":[{"internalId":1234567,"messages":null}],"failures":[]}}"#;
        assert_eq!(read_upload(201, body), Ok(Uploaded { activity_id: Some("1234567".into()), duplicate: false }));
    }

    #[test]
    fn an_upload_still_processing_has_no_activity_yet() {
        let body = r#"{"detailedImportResult":{"uploadId":"99","successes":[],"failures":[]}}"#;
        assert_eq!(read_upload(202, body), Ok(Uploaded { activity_id: None, duplicate: false }));
    }

    #[test]
    fn reads_a_duplicate() {
        let body = r#"{"detailedImportResult":{"successes":[],"failures":[{"internalId":42,"messages":[{"code":202,"content":"Duplicate Activity."}]}]}}"#;
        assert_eq!(read_upload(409, body), Ok(Uploaded { activity_id: Some("42".into()), duplicate: true }));
    }

    #[test]
    fn sorts_refusals() {
        assert!(read_upload(412, "{}").unwrap_err().starts_with("consent:"));
        let bad = r#"{"detailedImportResult":{"failures":[{"messages":[{"code":200,"content":"File is not valid."}]}]}}"#;
        assert_eq!(read_upload(400, bad), Err("rejected: File is not valid.".into()));
        assert!(!read_upload(503, "").unwrap_err().starts_with("rejected:"));
    }

    #[test]
    fn reads_listed_activities() {
        let l: Listed = serde_json::from_str(r#"{"activityId":5,"startTimeGMT":"2026-11-09 13:00:00","activityName":"Indoor Cycling"}"#).unwrap();
        assert_eq!(l, Listed { id: 5, start_gmt: Some("2026-11-09 13:00:00".into()) });
    }
}
