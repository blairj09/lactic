// The built-in MCP server, so an AI app the rider already uses (Claude Desktop, ChatGPT, Cursor,
// anything that speaks MCP) can be their coach. It listens on 127.0.0.1 only and needs the token
// in mcp.json. The tools themselves are the coach tools in the web layer (src/coach/tools.ts):
// Rust answers the MCP handshake and hands tools/list and tools/call to the main window, which
// runs them against the engine and answers through mcp_respond.
//
// AI apps that launch servers as a command (Claude Desktop) run `lactic --mcp`, a stdio bridge
// that forwards each JSON-RPC line to the running app. AI apps start their servers and list tools
// by themselves, often in the background, so none of that opens Lactic: while it's closed the bridge
// answers from what the app last said (mcp-offline.json), and only a tool the rider's chat really
// uses opens it.
//
// AI apps that can show MCP Apps (the io.modelcontextprotocol/ui extension) also get Lactic's cards:
// a `ui://` page drawn in the chat beside some tools' results. Such an app gets a session id starting
// `lactic-ui-` from initialize and sends it back on every request, so each request says whether its
// app shows cards without Lactic keeping any state (the id still works after Lactic restarts).

use axum::{extract::State as AxState, http::{HeaderMap, StatusCode}, response::IntoResponse, routing::post, Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::{oneshot, Mutex};

pub const DEFAULT_PORT: u16 = 47615;
/// Lactic Preview starts further up, so it can run beside Lactic without taking its port.
const PREVIEW_PORT: u16 = 47645;
/// Lactic Modular, further up again, so all three can run at once.
const MODULAR_PORT: u16 = 47675;

fn default_port() -> u16 {
    if crate::is_modular() { MODULAR_PORT } else if crate::is_preview() { PREVIEW_PORT } else { DEFAULT_PORT }
}
const PROTOCOL: &str = "2025-06-18";
/// The MCP Apps extension: interactive views a tool's result can show in the AI app.
const UI_EXTENSION: &str = "io.modelcontextprotocol/ui";
const UI_MIME: &str = "text/html;profile=mcp-app";
const UI_SESSION: &str = "lactic-ui-";
/// The tool Lactic's cards call for their buttons (CARD_ACTION_TOOL in src/mcp/card-data.ts).
const CARD_ACTION_TOOL: &str = "lactic_card_action";
const SESSION_HEADER: &str = "mcp-session-id";

#[derive(Serialize, Deserialize, Clone)]
pub struct McpInfo {
    pub port: u16,
    pub token: String,
}

pub struct Mcp {
    pub info: Mutex<Option<McpInfo>>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Result<Value, Value>>>>,
    next: AtomicU64,
    enabled: AtomicBool,
    /// The main window has said whether the external coach is on (it does as it starts).
    known: AtomicBool,
    /// The main window is listening for tool calls; one sent sooner would be lost.
    listening: AtomicBool,
    app: Mutex<Option<AppHandle>>,
    /// The AI app that last connected (its clientInfo), so Lactic can say who the coach is.
    client: Mutex<Option<String>>,
    /// What the bridge answers with while Lactic is closed, kept in mcp-offline.json.
    offline: std::sync::Mutex<Offline>,
}

/// The lists Lactic last gave AI apps, for the stdio bridge to answer with while the app is closed.
#[derive(Serialize, Deserialize, Default, Clone)]
struct Offline {
    enabled: bool,
    /// Results by method, with " ui" after it for apps that show cards.
    answers: HashMap<String, Value>,
}

fn offline_key(method: &str, ui: bool) -> String {
    if ui { format!("{method} ui") } else { method.to_string() }
}

fn offline_path(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join("mcp-offline.json")
}

fn save_offline(offline: &Offline) {
    let Some(dir) = data_dir() else { return };
    // Written beside and renamed, so a bridge never reads half a file.
    let tmp = dir.join("mcp-offline.json.tmp");
    if std::fs::write(&tmp, serde_json::to_string(offline).unwrap_or_default()).is_ok() {
        let _ = std::fs::rename(&tmp, offline_path(&dir));
    }
}

impl Default for Mcp {
    fn default() -> Self {
        Mcp { info: Mutex::new(None), pending: Mutex::new(HashMap::new()), next: AtomicU64::new(1), enabled: AtomicBool::new(false), known: AtomicBool::new(false), listening: AtomicBool::new(false), app: Mutex::new(None), client: Mutex::new(None), offline: std::sync::Mutex::new(Offline::default()) }
    }
}

pub fn info_path(data_dir: &PathBuf) -> PathBuf {
    data_dir.join("mcp.json")
}

fn load_or_create(data_dir: &PathBuf) -> McpInfo {
    if let Some(info) = std::fs::read_to_string(info_path(data_dir)).ok().and_then(|s| serde_json::from_str::<McpInfo>(&s).ok()) {
        return info;
    }
    use rand::Rng;
    let token: String = rand::thread_rng().sample_iter(&rand::distributions::Alphanumeric).take(40).map(char::from).collect();
    McpInfo { port: default_port(), token }
}

fn save(data_dir: &PathBuf, info: &McpInfo) {
    let _ = std::fs::create_dir_all(data_dir);
    let path = info_path(data_dir);
    let _ = std::fs::write(&path, serde_json::to_string_pretty(info).unwrap_or_default());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
}

/// Starts the server on the saved port, or the next free one, and records where it is.
pub async fn start(app: AppHandle, mcp: Arc<Mcp>, data_dir: PathBuf) {
    *mcp.app.lock().await = Some(app);
    let mut info = load_or_create(&data_dir);
    let mut listener = None;
    for port in std::iter::once(info.port).chain(default_port()..default_port() + 20) {
        if let Ok(l) = tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
            info.port = port;
            listener = Some(l);
            break;
        }
    }
    let Some(listener) = listener else { return };
    save(&data_dir, &info);
    *mcp.info.lock().await = Some(info);
    let router = Router::new().route("/mcp", post(handle).get(|| async { StatusCode::METHOD_NOT_ALLOWED })).with_state(mcp);
    let _ = axum::serve(listener, router).await;
}

fn rpc_result(id: &Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn rpc_error(id: &Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

async fn handle(AxState(mcp): AxState<Arc<Mcp>>, headers: HeaderMap, Json(body): Json<Value>) -> impl IntoResponse {
    let token = mcp.info.lock().await.as_ref().map(|i| i.token.clone()).unwrap_or_default();
    let auth = headers.get("authorization").and_then(|v| v.to_str().ok()).unwrap_or("");
    if auth != format!("Bearer {token}") {
        return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Missing or wrong token. Copy the setup from Lactic → Settings → Coach." }))).into_response();
    }
    let ui = headers.get(SESSION_HEADER).and_then(|v| v.to_str().ok()).is_some_and(|s| s.starts_with(UI_SESSION));
    let messages = match &body {
        Value::Array(list) => list.clone(),
        one => vec![one.clone()],
    };
    let mut out = vec![];
    let mut session = None;
    for m in messages {
        if m.get("method").and_then(|v| v.as_str()) == Some("initialize") && shows_cards(&m) {
            session = Some(new_ui_session());
        }
        if let Some(r) = answer(&mcp, m, ui).await {
            out.push(r);
        }
    }
    let mut response = if out.is_empty() {
        StatusCode::ACCEPTED.into_response()
    } else if body.is_array() {
        Json(Value::Array(out)).into_response()
    } else {
        Json(out.remove(0)).into_response()
    };
    if let Some(id) = session.and_then(|s| s.parse().ok()) {
        response.headers_mut().insert(SESSION_HEADER, id);
    }
    response
}

/// Whether the AI app said in initialize that it can show MCP Apps' HTML views.
fn shows_cards(initialize: &Value) -> bool {
    initialize["params"]["capabilities"]["extensions"][UI_EXTENSION]["mimeTypes"].as_array().is_some_and(|types| types.iter().any(|t| t.as_str() == Some(UI_MIME)))
}

fn new_ui_session() -> String {
    use rand::Rng;
    let tail: String = rand::thread_rng().sample_iter(&rand::distributions::Alphanumeric).take(24).map(char::from).collect();
    format!("{UI_SESSION}{tail}")
}

fn initialize_result(m: &Value) -> Value {
    let asked = m["params"]["protocolVersion"].as_str().unwrap_or(PROTOCOL);
    let mut capabilities = json!({ "tools": { "listChanged": false }, "resources": {} });
    if shows_cards(m) {
        capabilities["extensions"] = json!({ UI_EXTENSION: {} });
    }
    json!({
        "protocolVersion": asked,
        "capabilities": capabilities,
        "serverInfo": { "name": "lactic", "title": "Lactic", "version": env!("CARGO_PKG_VERSION") },
        "instructions": "You are the rider's cycling coach, working through Lactic. Lactic's engine owns every number (fitness, fatigue, form, FTP, zones, the plan): read them with the tools and never compute your own. To change the plan, use the propose_* tools; the rider sees each proposal in Lactic and applies it there."
    })
}

/// One JSON-RPC message's answer (none for a notification). `ui`: the app shows cards (its session says so).
async fn answer(mcp: &Mcp, m: Value, ui: bool) -> Option<Value> {
    let id = m.get("id").cloned()?; // Notifications get no answer.
    let method = m.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = m.get("params").cloned().unwrap_or(Value::Null);
    Some(match method {
        "initialize" => {
            let info = params.get("clientInfo");
            let name = info.and_then(|i| i.get("title").or_else(|| i.get("name"))).and_then(|v| v.as_str()).map(str::to_string);
            if name.is_some() {
                *mcp.client.lock().await = name;
            }
            rpc_result(&id, initialize_result(&m))
        }
        "ping" => rpc_result(&id, json!({})),
        "tools/list" | "tools/call" | "resources/list" | "resources/templates/list" | "resources/read" | "prompts/list" => {
            if matches!(method, "prompts/list") {
                return Some(rpc_result(&id, json!({ "prompts": [] })));
            }
            if matches!(method, "resources/templates/list") {
                return Some(rpc_result(&id, json!({ "resourceTemplates": [] })));
            }
            let resources = method.starts_with("resources/");
            if resources && !ui {
                // Lactic's only resources are its cards, for apps that show them.
                return Some(if method == "resources/list" { rpc_result(&id, json!({ "resources": [] })) } else { rpc_error(&id, -32002, "Resource not found") });
            }
            if !coach_on(mcp).await {
                return Some(if resources {
                    if method == "resources/list" { rpc_result(&id, json!({ "resources": [] })) } else { rpc_error(&id, -32002, "Lactic's coach tools are turned off") }
                } else {
                    rpc_result(&id, turned_off(method))
                });
            }
            match forward(mcp, method, params, ui).await {
                Ok(v) => rpc_result(&id, v),
                Err(e) => json!({ "jsonrpc": "2.0", "id": id, "error": e }),
            }
        }
        _ => rpc_error(&id, -32601, "Method not found"),
    })
}

const OFF_TOOL: &str = "lactic_status";
const OFF_TEXT: &str = "Lactic's coach tools are turned off, so there's no training data to read here. To use them, open Lactic, go to Settings → Coach and choose \"An AI app you already use\", or let AI apps connect alongside the built-in coach. To stop seeing Lactic here, remove it from this app's connectors.";

/// Whether the external coach is on. Right after Lactic opens (an AI app can open it), the main
/// window hasn't said yet or isn't listening, so wait a little for it rather than answer "off" by
/// mistake or lose the call.
async fn coach_on(mcp: &Mcp) -> bool {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
    while !(mcp.known.load(Ordering::Relaxed) && mcp.listening.load(Ordering::Relaxed)) && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    mcp.enabled.load(Ordering::Relaxed)
}

/// With the external coach off, Lactic still answers like a healthy server, so AI apps that keep
/// Lactic in their list (Claude Desktop) don't show an error: one tool that says how to turn the
/// coach on. AI apps list tools again from time to time, so turning it on needs no restart.
fn turned_off(method: &str) -> Value {
    if method == "tools/list" {
        json!({ "tools": [{
            "name": OFF_TOOL,
            "title": "Lactic status",
            "description": "Lactic's coach tools are turned off. Call this to tell the rider how to turn them on.",
            "inputSchema": { "type": "object", "properties": {} },
            "annotations": { "readOnlyHint": true }
        }] })
    } else {
        json!({ "content": [{ "type": "text", "text": OFF_TEXT }] })
    }
}

async fn forward(mcp: &Mcp, method: &str, params: Value, ui: bool) -> Result<Value, Value> {
    let app = mcp.app.lock().await.clone().ok_or_else(|| json!({ "code": -32002, "message": "Lactic is starting" }))?;
    let n = mcp.next.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel();
    mcp.pending.lock().await.insert(n, tx);
    let client = mcp.client.lock().await.clone();
    let _ = app.emit_to("main", "mcp:request", json!({ "requestId": n, "method": method, "params": params, "client": client, "ui": ui }));
    match tokio::time::timeout(Duration::from_secs(90), rx).await {
        Ok(Ok(r)) => r,
        _ => {
            mcp.pending.lock().await.remove(&n);
            Err(json!({ "code": -32003, "message": "Lactic didn't answer in time. Is its window open?" }))
        }
    }
}

#[tauri::command]
pub async fn mcp_respond(mcp: State<'_, Arc<Mcp>>, request_id: u64, result: Option<Value>, error: Option<Value>) -> Result<(), String> {
    if let Some(tx) = mcp.pending.lock().await.remove(&request_id) {
        let _ = tx.send(match error {
            Some(e) => Err(e),
            None => Ok(result.unwrap_or(Value::Null)),
        });
    }
    Ok(())
}

/// Brings Lactic's window forward, for a card's "Open in Lactic" (the window navigates itself).
#[tauri::command]
pub fn mcp_show_main(app: AppHandle) {
    crate::apps::show_main(&app);
}

#[tauri::command]
pub fn mcp_set_enabled(mcp: State<'_, Arc<Mcp>>, enabled: bool) {
    mcp.enabled.store(enabled, Ordering::Relaxed);
    mcp.known.store(true, Ordering::Relaxed);
    let mut offline = mcp.offline.lock().unwrap();
    offline.enabled = enabled;
    // Until the window has given its lists, last time's file stays as it is.
    if !offline.answers.is_empty() {
        save_offline(&offline);
    }
}

#[tauri::command]
pub fn mcp_listening(mcp: State<'_, Arc<Mcp>>) {
    mcp.listening.store(true, Ordering::Relaxed);
}

/// The window's lists (src/mcp/bridge.ts), for the bridge to answer with while Lactic is closed.
#[tauri::command]
pub fn mcp_save_offline(mcp: State<'_, Arc<Mcp>>, answers: HashMap<String, Value>) {
    let mut offline = mcp.offline.lock().unwrap();
    offline.enabled = mcp.enabled.load(Ordering::Relaxed);
    offline.answers = answers;
    save_offline(&offline);
}

/// The bridge's answer to a message while Lactic is closed, or None when it needs the app: a tool
/// the chat is using. `saved` is mcp-offline.json (nothing before Lactic has run once).
fn answer_closed(m: &Value, ui: bool, saved: Option<&Offline>) -> Option<Closed> {
    let Some(id) = m.get("id") else { return Some(Closed::Nothing) };
    let method = m["method"].as_str().unwrap_or("");
    let off = saved.is_some_and(|s| !s.enabled);
    let kept = || saved.filter(|s| s.enabled).and_then(|s| s.answers.get(&offline_key(method, ui))).cloned();
    Some(Closed::Reply(match method {
        "initialize" => rpc_result(id, initialize_result(m)),
        "ping" => rpc_result(id, json!({})),
        "prompts/list" => rpc_result(id, json!({ "prompts": [] })),
        "resources/templates/list" => rpc_result(id, json!({ "resourceTemplates": [] })),
        "resources/list" => rpc_result(id, kept().unwrap_or_else(|| json!({ "resources": [] }))),
        "resources/read" => match kept().filter(|r| r["contents"][0]["uri"] == m["params"]["uri"]) {
            Some(r) => rpc_result(id, r),
            None => rpc_error(id, -32002, "Resource not found"),
        },
        "tools/list" if off => rpc_result(id, turned_off(method)),
        "tools/list" => rpc_result(id, kept().unwrap_or_else(first_tool)),
        "tools/call" if off => rpc_result(id, turned_off(method)),
        // A card drawn again in an old chat asks after its suggestion by itself; that's no reason to open.
        "tools/call" if m["params"]["name"] == CARD_ACTION_TOOL && m["params"]["arguments"]["action"] == "status" => {
            rpc_result(id, json!({ "content": [{ "type": "text", "text": "Lactic is closed." }], "isError": true }))
        }
        "tools/call" => return None,
        _ => rpc_error(id, -32601, "Method not found"),
    }))
}

#[derive(Debug, PartialEq)]
enum Closed {
    /// A notification: nothing to say.
    Nothing,
    Reply(Value),
}

/// The tools before Lactic has saved its list: the one to start with, which opens Lactic when used.
fn first_tool() -> Value {
    json!({ "tools": [{
        "name": "get_overview",
        "title": "Get overview",
        "description": "Start here. A snapshot of the rider today: fitness, fatigue and form, recovery, this week's plan, upcoming events and recent rides. Opens Lactic if it's closed.",
        "inputSchema": { "type": "object", "properties": {} },
        "annotations": { "readOnlyHint": true }
    }] })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn off() -> Mcp {
        let mcp = Mcp::default();
        mcp.known.store(true, Ordering::Relaxed);
        mcp.listening.store(true, Ordering::Relaxed);
        mcp
    }

    #[tokio::test]
    async fn coach_off_lists_a_status_tool_not_an_error() {
        let r = answer(&off(), json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }), false).await.unwrap();
        assert!(r.get("error").is_none());
        assert_eq!(r["result"]["tools"][0]["name"], OFF_TOOL);
    }

    #[tokio::test]
    async fn coach_off_tool_call_says_how_to_turn_it_on() {
        let r = answer(&off(), json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "get_fitness" } }), false).await.unwrap();
        assert!(r.get("error").is_none());
        assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("Settings → Coach"));
    }

    #[tokio::test]
    async fn initialize_and_ping_work_with_the_coach_off() {
        let mcp = off();
        let r = answer(&mcp, json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {} }), false).await.unwrap();
        assert_eq!(r["result"]["serverInfo"]["name"], "lactic");
        let r = answer(&mcp, json!({ "jsonrpc": "2.0", "id": 3, "method": "ping" }), false).await.unwrap();
        assert!(r.get("error").is_none());
    }

    fn initialize_with(capabilities: Value) -> Value {
        json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize", "params": { "capabilities": capabilities } })
    }

    #[test]
    fn cards_only_for_apps_that_show_mcp_apps_html() {
        assert!(shows_cards(&initialize_with(json!({ "extensions": { "io.modelcontextprotocol/ui": { "mimeTypes": ["text/html;profile=mcp-app"] } } }))));
        assert!(!shows_cards(&initialize_with(json!({}))));
        assert!(!shows_cards(&initialize_with(json!({ "extensions": { "io.modelcontextprotocol/ui": { "mimeTypes": ["text/plain"] } } }))));
        assert!(new_ui_session().starts_with(UI_SESSION));
    }

    #[tokio::test]
    async fn initialize_declares_the_extension_back() {
        let caps = json!({ "extensions": { "io.modelcontextprotocol/ui": { "mimeTypes": ["text/html;profile=mcp-app"] } } });
        let r = answer(&off(), initialize_with(caps), false).await.unwrap();
        assert!(r["result"]["capabilities"]["extensions"]["io.modelcontextprotocol/ui"].is_object());
        let r = answer(&off(), initialize_with(json!({})), false).await.unwrap();
        assert!(r["result"]["capabilities"].get("extensions").is_none());
    }

    #[tokio::test]
    async fn no_cards_for_apps_that_dont_show_them() {
        let r = answer(&off(), json!({ "jsonrpc": "2.0", "id": 4, "method": "resources/list" }), false).await.unwrap();
        assert_eq!(r["result"]["resources"], json!([]));
        let r = answer(&off(), json!({ "jsonrpc": "2.0", "id": 5, "method": "resources/read", "params": { "uri": "ui://lactic/card" } }), false).await.unwrap();
        assert!(r.get("error").is_some());
    }

    fn ask(method: &str, params: Value) -> Value {
        json!({ "jsonrpc": "2.0", "id": 7, "method": method, "params": params })
    }

    fn saved() -> Offline {
        Offline {
            enabled: true,
            answers: HashMap::from([
                ("tools/list".to_string(), json!({ "tools": [{ "name": "get_plan" }] })),
                ("tools/list ui".to_string(), json!({ "tools": [{ "name": "get_plan" }, { "name": CARD_ACTION_TOOL }] })),
                ("resources/read ui".to_string(), json!({ "contents": [{ "uri": "ui://lactic/card", "text": "<p>" }] })),
            ]),
        }
    }

    fn reply(m: Value, ui: bool, saved: Option<&Offline>) -> Value {
        match answer_closed(&m, ui, saved) {
            Some(Closed::Reply(v)) => v,
            other => panic!("expected a reply without opening Lactic, got {other:?}"),
        }
    }

    #[test]
    fn a_closed_lactic_opens_only_for_a_tool_the_chat_uses() {
        let s = saved();
        assert_eq!(reply(ask("initialize", json!({})), false, Some(&s))["result"]["serverInfo"]["name"], "lactic");
        assert_eq!(answer_closed(&json!({ "method": "notifications/initialized" }), false, Some(&s)), Some(Closed::Nothing));
        for method in ["ping", "prompts/list", "resources/list", "resources/templates/list"] {
            assert!(reply(ask(method, json!({})), false, Some(&s)).get("error").is_none());
        }
        assert_eq!(reply(ask("tools/list", json!({})), false, Some(&s))["result"]["tools"].as_array().unwrap().len(), 1);
        assert_eq!(reply(ask("tools/list", json!({})), true, Some(&s))["result"]["tools"].as_array().unwrap().len(), 2);
        assert_eq!(reply(ask("resources/read", json!({ "uri": "ui://lactic/card" })), true, Some(&s))["result"]["contents"][0]["text"], "<p>");
        assert_eq!(answer_closed(&ask("tools/call", json!({ "name": "get_plan" })), false, Some(&s)), None);
    }

    #[test]
    fn an_old_card_checking_itself_doesnt_open_lactic_but_its_buttons_do() {
        let card = |action: &str| ask("tools/call", json!({ "name": CARD_ACTION_TOOL, "arguments": { "action": action } }));
        assert_eq!(reply(card("status"), true, Some(&saved()))["result"]["isError"], true);
        assert_eq!(answer_closed(&card("apply"), true, Some(&saved())), None);
    }

    #[test]
    fn closed_with_the_coach_off_or_never_run() {
        let off = Offline { enabled: false, ..saved() };
        assert_eq!(reply(ask("tools/list", json!({})), false, Some(&off))["result"]["tools"][0]["name"], OFF_TOOL);
        assert!(reply(ask("tools/call", json!({ "name": "get_plan" })), false, Some(&off))["result"]["content"][0]["text"].as_str().unwrap().contains("Settings → Coach"));
        assert_eq!(reply(ask("tools/list", json!({})), false, None)["result"]["tools"][0]["name"], "get_overview");
    }

    #[test]
    fn adding_lactic_to_claude_keeps_the_rest_and_never_replaces_a_broken_file() {
        let kept = with_lactic(Some(r#"{ "theme": "dark", "mcpServers": { "other": { "command": "x" } } }"#), "/lactic").unwrap();
        let v: Value = serde_json::from_str(&kept).unwrap();
        assert_eq!((&v["theme"], &v["mcpServers"]["other"]["command"]), (&json!("dark"), &json!("x")));
        assert_eq!(v["mcpServers"][server_name()]["command"], "/lactic");
        assert!(with_lactic(None, "/lactic").is_ok() && with_lactic(Some(" "), "/lactic").is_ok());
        for broken in [r#"{ "mcpServers": { "other": {}, } }"#, "[]", r#"{ "mcpServers": [] }"#] {
            assert_eq!(with_lactic(Some(broken), "/lactic"), Err(CONFIG_UNREADABLE.to_string()));
        }
    }

    #[test]
    fn finds_the_mac_app_to_open() {
        assert_eq!(app_bundle(std::path::Path::new("/Applications/Lactic Preview.app/Contents/MacOS/lactic")), Some(std::path::Path::new("/Applications/Lactic Preview.app")));
        assert_eq!(app_bundle(std::path::Path::new("/repo/target/debug/lactic")), None);
    }

    #[tokio::test]
    async fn the_bridge_introduces_the_ai_app_to_a_lactic_opened_later() {
        let dir = std::env::temp_dir().join(format!("lactic-bridge-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut bridge = Bridge::new(Some(dir.clone()), || panic!("opened Lactic"));
        let hello = ask("initialize", json!({ "clientInfo": { "name": "Claude" } }));
        assert!(bridge.send(&hello).await.unwrap().unwrap().contains("serverInfo"));
        assert!(bridge.send(&ask("tools/list", json!({}))).await.unwrap().unwrap().contains("get_overview"));

        // Lactic opens.
        let mcp = Arc::new(off());
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let info = McpInfo { port: listener.local_addr().unwrap().port(), token: "t".into() };
        save(&dir, &info);
        *mcp.info.lock().await = Some(info);
        let router = Router::new().route("/mcp", post(handle)).with_state(mcp.clone());
        tokio::spawn(async move { axum::serve(listener, router).await });
        assert!(bridge.send(&ask("tools/list", json!({}))).await.unwrap().unwrap().contains(OFF_TOOL));
        assert_eq!(mcp.client.lock().await.as_deref(), Some("Claude"));
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpSetup {
    url: Option<String>,
    token: Option<String>,
    command: String,
    claude_config: Option<String>,
    /// Lactic is in Claude Desktop's MCP servers.
    claude_added: bool,
}

/// Where the server is, and what an AI app needs to reach it.
#[tauri::command]
pub async fn mcp_setup(mcp: State<'_, Arc<Mcp>>) -> Result<McpSetup, String> {
    let info = mcp.info.lock().await.clone();
    let command = own_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| "lactic".into());
    Ok(McpSetup {
        url: info.as_ref().map(|i| format!("http://127.0.0.1:{}/mcp", i.port)),
        token: info.map(|i| i.token),
        command,
        claude_config: claude_config_path().map(|p| p.to_string_lossy().into_owned()),
        claude_added: claude_has_lactic(),
    })
}

/// The program an AI app should launch for `--mcp`. An AppImage runs from a temporary mount, so
/// it's the AppImage file itself (Linux sets $APPIMAGE), not the binary inside it.
fn own_exe() -> std::io::Result<PathBuf> {
    if let Some(p) = std::env::var_os("APPIMAGE") {
        return Ok(PathBuf::from(p));
    }
    std::env::current_exe()
}

fn claude_config_path() -> Option<PathBuf> {
    // Application Support on a Mac, %APPDATA% on Windows, ~/.config on Linux.
    let base = dirs::config_dir()?.join("Claude");
    Some(base.join("claude_desktop_config.json"))
}

fn claude_has_lactic() -> bool {
    let Some(path) = claude_config_path() else { return false };
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .is_some_and(|c| c.get("mcpServers").and_then(|m| m.get(server_name())).is_some())
}

/// Adds Lactic to Claude Desktop's MCP servers, keeping everything else in its config. Claude
/// Desktop picks it up after a restart.
#[tauri::command]
pub fn mcp_install_claude() -> Result<String, String> {
    let path = claude_config_path().ok_or("Couldn't find Claude Desktop's settings folder")?;
    let exe = own_exe().map_err(|e| e.to_string())?;
    let was = match std::fs::read_to_string(&path) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(_) => return Err(CONFIG_UNREADABLE.into()),
    };
    let config = with_lactic(was.as_deref(), &exe.to_string_lossy())?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    if was.is_some() {
        let _ = std::fs::copy(&path, path.with_extension("json.bak"));
    }
    std::fs::write(&path, config).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

const CONFIG_UNREADABLE: &str = "Lactic couldn't read Claude Desktop's settings file, so it left it alone. In Claude Desktop, open Settings → Developer → Edit Config and fix the file, then try again.";

/// Claude Desktop's config with Lactic in its MCP servers and everything else as it was. An error when
/// it isn't one Lactic understands, so a file with a typo in it is never replaced.
fn with_lactic(was: Option<&str>, exe: &str) -> Result<String, String> {
    let text = was.unwrap_or("").trim_start_matches('\u{feff}').trim();
    let mut config: Value = if text.is_empty() { json!({}) } else { serde_json::from_str(text).map_err(|_| CONFIG_UNREADABLE)? };
    let servers = config.as_object_mut().ok_or(CONFIG_UNREADABLE)?.entry("mcpServers").or_insert_with(|| json!({}));
    servers.as_object_mut().ok_or(CONFIG_UNREADABLE)?.insert(server_name().into(), json!({ "command": exe, "args": ["--mcp"] }));
    serde_json::to_string_pretty(&config).map_err(|e| e.to_string())
}

/// Tauri keeps app data in <data dir>/<identifier> on every OS (Lactic Preview has its own).
fn data_dir() -> Option<PathBuf> {
    Some(dirs::data_dir()?.join(crate::identifier()))
}

/// The name Lactic goes by in Claude Desktop's MCP servers: "lactic", or "lactic-preview" for a
/// preview build, so installing a preview's bridge never replaces the real app's.
fn server_name() -> &'static str {
    if crate::is_modular() { "lactic-modular" } else if crate::is_preview() { "lactic-preview" } else { "lactic" }
}

/// `lactic --mcp`: JSON-RPC over stdin and stdout, forwarded to the running app.
pub fn run_stdio_bridge() {
    let rt = tokio::runtime::Builder::new_multi_thread().enable_all().build().expect("runtime");
    rt.block_on(async {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let mut lines = BufReader::new(tokio::io::stdin()).lines();
        let mut stdout = tokio::io::stdout();
        let mut bridge = Bridge::new(data_dir(), open_app);
        while let Ok(Some(line)) = lines.next_line().await {
            if line.trim().is_empty() {
                continue;
            }
            let message: Value = match serde_json::from_str(&line) {
                Ok(v) => v,
                Err(_) => continue,
            };
            let out = match (bridge.send(&message).await, message.get("id")) {
                (Ok(body), _) => body,
                (Err(e), Some(id)) => Some(rpc_error(id, -32000, &e).to_string()),
                (Err(_), None) => None,
            };
            if let Some(text) = out {
                let _ = stdout.write_all(text.as_bytes()).await;
                let _ = stdout.write_all(b"\n").await;
                let _ = stdout.flush().await;
            }
        }
    });
}

/// Opens Lactic itself, from its bridge, on its own: an AI app that stops its bridge stops
/// everything the bridge started, and that must never close Lactic (a ride may be under way).
fn open_app() {
    use std::process::{Command, Stdio};
    let Ok(exe) = std::env::current_exe() else { return };
    // On a Mac the system opens the app, so it isn't the bridge's child at all.
    #[cfg(target_os = "macos")]
    if let Some(bundle) = app_bundle(&exe) {
        if Command::new("/usr/bin/open").arg(bundle).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success()) {
            return;
        }
    }
    // On Windows the desktop (Explorer) opens it, for the same reason: AI apps stop a bridge
    // together with every process under it.
    #[cfg(windows)]
    if let Some(windows) = std::env::var_os("SystemRoot") {
        let explorer = PathBuf::from(windows).join("explorer.exe");
        if Command::new(explorer).arg(&exe).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().is_ok() {
            return;
        }
    }
    let mut command = Command::new(exe);
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0000_0008 | 0x0000_0200);
    let _ = command.spawn();
}

/// The .app a Mac program runs from (Lactic.app/Contents/MacOS/lactic), if it's in one.
#[cfg(any(target_os = "macos", test))]
fn app_bundle(exe: &std::path::Path) -> Option<&std::path::Path> {
    exe.ancestors().find(|p| p.extension().is_some_and(|e| e == "app"))
}

/// One AI app's connection, from the bridge's side.
struct Bridge {
    client: reqwest::Client,
    dir: Option<PathBuf>,
    open: fn(),
    /// The session id given at initialize (apps that show cards get one), sent back on every request.
    session: Option<String>,
    /// The AI app's initialize, said again to a Lactic that opened after it.
    hello: Option<Value>,
    /// The running Lactic has heard `hello`, so it knows who the coach is.
    greeted: bool,
}

impl Bridge {
    fn new(dir: Option<PathBuf>, open: fn()) -> Self {
        Bridge { client: reqwest::Client::new(), dir, open, session: None, hello: None, greeted: false }
    }

    /// The answer to one message, from the running app or, while it's closed, from what it last said.
    async fn send(&mut self, message: &Value) -> Result<Option<String>, String> {
        let first = message["method"] == "initialize";
        if first {
            self.hello = Some(message.clone());
            self.greeted = false;
            self.session = None;
        }
        if let Some(reply) = self.reach(message, first).await? {
            return Ok(reply);
        }
        if first && shows_cards(message) {
            self.session = Some(new_ui_session());
        }
        let saved = self.dir.as_deref().and_then(|d| std::fs::read_to_string(offline_path(d)).ok()).and_then(|s| serde_json::from_str::<Offline>(&s).ok());
        match answer_closed(message, self.session.is_some(), saved.as_ref()) {
            Some(Closed::Nothing) => return Ok(None),
            Some(Closed::Reply(v)) => return Ok(Some(v.to_string())),
            None => {}
        }
        // The chat is using a tool: open the app, then wait for its server.
        (self.open)();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(40);
        while tokio::time::Instant::now() < deadline {
            tokio::time::sleep(Duration::from_millis(500)).await;
            if let Some(reply) = self.reach(message, false).await? {
                return Ok(reply);
            }
        }
        Err("Lactic isn't running and didn't open. Open Lactic and try again.".into())
    }

    /// Asks the running app, introducing the AI app first if this Lactic hasn't met it.
    /// None: the app isn't running.
    async fn reach(&mut self, message: &Value, first: bool) -> Result<Option<Option<String>>, String> {
        if !first && !self.greeted {
            if let Some(hello) = self.hello.clone() {
                if self.post(&hello).await?.is_none() {
                    return Ok(None);
                }
                self.greeted = true;
            }
        }
        let reply = self.post(message).await?;
        self.greeted = reply.is_some() && (first || self.greeted);
        Ok(reply)
    }

    async fn post(&mut self, message: &Value) -> Result<Option<Option<String>>, String> {
        let Some(info) = self.dir.as_ref().and_then(|d| std::fs::read_to_string(info_path(d)).ok()).and_then(|s| serde_json::from_str::<McpInfo>(&s).ok()) else {
            return Ok(None);
        };
        let mut request = self
            .client
            .post(format!("http://127.0.0.1:{}/mcp", info.port))
            .bearer_auth(&info.token)
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream");
        if let Some(id) = self.session.as_deref() {
            request = request.header(SESSION_HEADER, id);
        }
        let res = match request.body(message.to_string()).send().await {
            Ok(r) => r,
            Err(e) if e.is_connect() => return Ok(None),
            Err(e) => return Err(e.to_string()),
        };
        if let Some(id) = res.headers().get(SESSION_HEADER).and_then(|v| v.to_str().ok()) {
            self.session = Some(id.to_string());
        }
        if res.status() == StatusCode::ACCEPTED {
            return Ok(Some(None));
        }
        let text = res.text().await.map_err(|e| e.to_string())?;
        Ok(Some(if text.trim().is_empty() { None } else { Some(text) }))
    }
}
