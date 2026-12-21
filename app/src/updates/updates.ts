// Lactic's updates. On every start (and every few hours while it stays open) the app asks GitHub
// Releases for latest.json. When a newer signed build is there, the corner prompt (prompt.tsx)
// offers it; "Update and restart" downloads it, checks its signature, installs it and restarts.
// Check for Updates… in the Mac's Lactic menu and Settings → About check by hand. Nothing happens in a browser or a development build.
// The card lists what's new (the release's notes, from latest.json), and after the restart the
// new version says once what changed.
// A found update downloads in the background, so installing it is quick. Mid-ride, the Ride screen
// offers "Update and keep riding": the ride is kept with its place (src/ride/resume-store.ts) and
// Lactic reopens on it after the restart.

import { useSyncExternalStore } from "react";
import { isDesktop, listen } from "~/platform/native";
import { getSetting, setSetting } from "~/settings/store";
import { forgetResume, keepRideForRestart } from "~/ride/resume-store";

export type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "current"; checkedAt: number; announce?: boolean }
  /** `ready`: downloaded in the background, so installing it takes seconds. */
  | { status: "available"; version: string; notes: string[]; ready?: boolean }
  | { status: "installing"; version: string; downloaded: number; total?: number; keepRiding?: boolean }
  /** `keepRiding`: a ride under way was kept and picks up after the restart. */
  | { status: "restarting"; version: string; keepRiding?: boolean }
  | { status: "error"; message: string; version?: string; notes?: string[]; announce?: boolean };

/** Just installed, shown once after the restart. */
export interface Installed {
  version: string;
  notes: string[];
}

const INSTALLED = "updates.installed";

/** Updates run only in packaged desktop builds; `tauri dev` has nothing to replace. */
export const updatesSupported = isDesktop && !import.meta.env.DEV;

const EVERY = 6 * 60 * 60 * 1000;

type Pending = Awaited<ReturnType<typeof import("@tauri-apps/plugin-updater").check>>;

let state: UpdateState = { status: "idle" };
let pending: Pending = null;
/** The pending update's bytes are downloaded and waiting to install. */
let downloaded: string | null = null;
let downloading: Promise<void> | null = null;
let dismissed: string | null = null;
let installed: Installed | null = null;
const listeners = new Set<() => void>();

function set(next: UpdateState) {
  state = next;
  for (const l of listeners) l();
}

export function getState(): UpdateState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useUpdates(): UpdateState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** The version the rider chose "Later" for; the prompt stays away until the next start. */
export function dismissedVersion(): string | null {
  return dismissed;
}

export function dismiss() {
  if (state.status === "current" || (state.status === "error" && !state.version)) return set({ status: "idle" });
  if (state.status !== "available" && state.status !== "error") return;
  if (!state.version) return;
  dismissed = state.version;
  set({ status: "available", version: state.version, notes: state.notes ?? [], ready: downloaded === state.version });
}

/** The notes of a release as a list: one line per change, Markdown bullets and links stripped. */
export function parseNotes(body: string | undefined | null): string[] {
  if (!body) return [];
  return body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[-*]\s+/.test(l))
    .map((l) => l.replace(/^[-*]\s+/, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").trim())
    .filter(Boolean);
}

/** The version this start updated to, if it did: what the "Updated" card shows until dismissed. */
export function justInstalled(): Installed | null {
  return installed;
}

export async function dismissInstalled() {
  installed = null;
  set({ ...state });
  await setSetting(INSTALLED, null);
}

async function loadInstalled() {
  const saved = await getSetting<Installed | null>(INSTALLED, null);
  if (!saved) return;
  // The version the updater compares against (tauri.conf.json), not the crate's.
  const version = await (await import("@tauri-apps/api/app")).getVersion();
  // A different version means the install didn't take; nothing to announce.
  if (version === saved.version) installed = saved;
  else await setSetting(INSTALLED, null);
  set({ ...state });
}

/**
 * Asks for a newer version. `quiet` (the automatic checks) keeps failures to itself: being offline
 * at start isn't worth a message. A manual check says what went wrong; `announce` (the menu item)
 * also puts "up to date" or the error on a card, since there's no button beside it to show it.
 */
export async function checkForUpdate({ quiet = false, announce = false } = {}): Promise<UpdateState> {
  if (!updatesSupported) return state;
  if (state.status === "checking" || state.status === "installing" || state.status === "restarting") return state;
  const before = state;
  set({ status: "checking" });
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check({ timeout: 30_000 });
    // The same version again: keep the one already downloaded (or downloading) rather than start over.
    if (update && pending && update.version === pending.version) await update.close().catch(() => undefined);
    else {
      await pending?.close().catch(() => undefined);
      pending = update;
      downloaded = null;
      downloading = null;
    }
    if (update && !quiet) dismissed = null;
    set(update ? { status: "available", version: update.version, notes: parseNotes(update.body), ready: downloaded === update.version } : { status: "current", checkedAt: Date.now(), announce });
    if (update) void download();
  } catch (e) {
    set(quiet ? (before.status === "available" ? before : { status: "idle" }) : { status: "error", message: describe(e), announce });
  }
  return state;
}

/**
 * Downloads the update found by the last check in the background, so installing it later takes
 * seconds: mid-ride, that's all the restart costs. Quiet: a failed download is tried again at install.
 */
function download(): Promise<void> {
  const update = pending;
  if (!update || downloaded === update.version) return Promise.resolve();
  downloading ??= update
    .download()
    .then(() => {
      if (pending !== update) return;
      downloaded = update.version;
      if (state.status === "available" && state.version === update.version) set({ ...state, ready: true });
    })
    .catch(() => {
      if (pending === update) downloading = null;
    });
  return downloading;
}

/**
 * Installs the update found by the last check (downloading it first if it isn't yet), then restarts
 * Lactic. A ride under way is kept with its place first, and the next start picks it up.
 */
export async function installUpdate(): Promise<void> {
  const update = pending;
  if (!update) return;
  if (state.status === "installing" || state.status === "restarting") return;
  const version = update.version;
  const notes = parseNotes(update.body);
  let got = 0;
  let total: number | undefined;
  let keepRiding = false;
  set({ status: "installing", version, downloaded: got });
  try {
    // Saved first: on Windows the installer closes the app before install returns.
    // If the install doesn't take, the next start sees the old version and drops it.
    await setSetting(INSTALLED, { version, notes } satisfies Installed);
    if (downloading) await downloading;
    if (downloaded !== version) {
      await update.download((event) => {
        if (event.event === "Started") total = event.data.contentLength ?? undefined;
        else if (event.event === "Progress") got += event.data.chunkLength;
        if (event.event !== "Finished") set({ status: "installing", version, downloaded: got, total });
      });
      downloaded = version;
    }
    // Last thing before the install, so the ride is kept up to the second it stops.
    keepRiding = await keepRideForRestart().catch(() => false);
    if (keepRiding) set({ status: "installing", version, downloaded: got, total, keepRiding });
    // On Windows the installer takes over here and closes the app itself.
    await update.install();
    set({ status: "restarting", version, keepRiding });
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  } catch (e) {
    if (keepRiding) await forgetResume().catch(() => undefined);
    set({ status: "error", message: describe(e), version, notes });
  }
}

/** Checks now and then every few hours. Returns a stop function. */
export function startUpdateChecks(): () => void {
  if (!updatesSupported) return () => undefined;
  void loadInstalled().catch(() => undefined);
  void checkForUpdate({ quiet: true });
  const timer = setInterval(() => void checkForUpdate({ quiet: true }), EVERY);
  // Lactic → Check for Updates… on a Mac (src-tauri/src/lib.rs).
  const unlisten = listen("lactic:check-updates", () => void checkForUpdate({ announce: true }));
  return () => {
    clearInterval(timer);
    void unlisten.then((stop) => stop());
  };
}

export function releaseUrl(version: string): string {
  return `https://github.com/blairj09/lactic/releases/tag/v${version.replace(/^v/, "")}`;
}

function describe(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/signature/i.test(text)) return "The download didn't match Lactic's signature, so it wasn't installed.";
  if (/network|connect|dns|timed? ?out|offline|request/i.test(text)) return "Couldn't reach GitHub to check for updates. Are you online?";
  return text;
}
