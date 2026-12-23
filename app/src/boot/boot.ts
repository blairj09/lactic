// Startup: the database first (open and bring up to date), then the settings that decide what the
// web app's shared code sees (the coach on or off), then the app.

import { createRoot } from "react-dom/client";
import { createElement } from "react";
import { applyContrast, readTheme, setTheme, watchAppearance } from "@shared/theme";
import { setSql } from "~/db/sql";
import { cachedReads } from "~/db/read-cache";
import { migrate } from "~/db/migrate";
import { isDesktop, appInfo, invoke, setOs } from "~/platform/native";
import { tauriSql } from "~/platform/tauri-sql";
import { installFetch } from "~/platform/fetch";
import { installWebBluetooth } from "~/bluetooth/web-bluetooth";
import { registerRoutes } from "./routes";
import { applyEnv } from "./env";
import { isDemo } from "~/demo/flag";
import { isTryRide } from "~/try/flag";
import { hideLoader } from "./loader";
import { applySharedPrefs, installSharedPrefs } from "~/settings/shared-prefs";
import { installPluginSource } from "~/plugins/source";
import { setLayoutDevice } from "@/lib/layout-data";
import { installWindowDrag } from "./window-drag";

export async function boot() {
  setTheme(readTheme());
  applyContrast();
  watchAppearance();
  const info = await appInfo().catch(() => null);
  if (info) setOs(info.os);
  // The iPhone keeps its own Today, tabs and ride fields (web/lib/layout-data.ts).
  if (info?.mobile) setLayoutDevice("phone");
  if (info?.os === "macos") document.documentElement.dataset.desktop = "macos";
  // The window moves by its top bar on desktops (the overlay window drags itself).
  if (info && !info.mobile) installWindowDrag();
  if (info?.mobile) document.documentElement.dataset.phone = info.os === "android" ? "android" : "ios";
  const root = createRoot(document.getElementById("root")!);
  try {
    await start(root);
  } finally {
    hideLoader();
  }
}

async function start(root: ReturnType<typeof createRoot>) {
  try {
    let db = tauriSql;
    if (!isDesktop) {
      const { openSqlJs } = await import("~/db/sqljs");
      const wasm = (await import("sql.js/dist/sql-wasm.wasm?url")).default;
      // The website demo and try-a-ride page start with a fresh database on every visit.
      db = await openSqlJs({ wasmUrl: wasm, persist: !isDemo && !isTryRide });
    }
    await migrate(db);
    // Notes each change for a paired iPhone (src-tauri/src/sync.rs).
    if (isDesktop) await invoke("sync_prepare").catch((e) => console.error("sync_prepare", e));
    // Reads are answered from memory until something writes (db/read-cache.ts).
    setSql(cachedReads(db));
    // The coach's plugin tools read installed plugins from the database (only ones shared with it).
    installPluginSource();
    // Units and a few ride habits follow the rider to a paired iPhone (settings/shared-prefs.ts).
    installSharedPrefs();
    await applySharedPrefs().catch((e) => console.error("shared prefs", e));
    installFetch();
    // The try-a-ride page keeps Chrome's own Bluetooth for real trainers; it puts Lactic's in place
    // (with the simulated gear) only when the visitor picks a simulated ride.
    if (!isTryRide) await installWebBluetooth({ keepChrome: isDemo });
    registerRoutes();
    if (isDemo) await (await import("~/demo/setup")).setupDemo();
    await applyEnv();
    const { default: App } = isTryRide ? await import("~/try/try-ride") : await import("~/app/App");
    root.render(createElement(App));
    if (isDemo && window.parent !== window) window.parent.postMessage({ lactic: "ready" }, "*");
  } catch (e) {
    console.error(e);
    root.render(createElement("pre", { style: { padding: 24, whiteSpace: "pre-wrap" } }, `Lactic couldn't start.\n\n${e instanceof Error ? e.stack ?? e.message : String(e)}`));
  }
}
