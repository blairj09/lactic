// The iPhone keeping in step with the computer (sync.rs does the rows). Each round sends what the
// phone changed and takes a page of what the computer changed, until both are caught up. It runs
// when the app opens or comes back to the front, every couple of minutes while it's open, and after
// Health wakes the app.

import { invoke, phoneWord } from "~/platform/native";
import { getSetting, setSetting } from "~/settings/store";
import { providePhoneSync } from "@/lib/phone-sync";
import { revalidatePath } from "~/shims/next-cache";
import { applySharedPrefs } from "~/settings/shared-prefs";
import { syncKeys } from "./keys";
import { phoneStatus, send } from "./plugin";
import { within } from "./within";

interface Outgoing {
  cursor: unknown;
  changes: { t: string; k: unknown[]; r: Record<string, unknown> | null }[];
  upto: number;
  more: boolean;
}

interface Reply {
  cursor: unknown;
  changes: Outgoing["changes"];
  more: boolean;
  applied: number;
  rejected: string[];
}

export interface LinkState {
  running: boolean;
  /** When the last try finished, and how it went. */
  at: number | null;
  /** When a sync last went all the way through. */
  ok: number | null;
  error: string | null;
  /** Rows brought in from the computer last time (a first sync can be thousands). */
  received: number;
  /** Why the API keys didn't come across last time (the rows may still have). */
  keysError: string | null;
}

let state: LinkState = { running: false, at: null, ok: null, error: null, received: 0, keysError: null };
/** Kept on this phone (sync.* settings never sync). */
const LAST_OK = "sync.lastOk";
void getSetting<number | null>(LAST_OK, null)
  .then((ok) => {
    if (ok && !state.ok) publish({ ok });
  })
  .catch(() => {});
const listeners = new Set<(s: LinkState) => void>();
const publish = (next: Partial<LinkState>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l(state));
};

export function onLinkState(cb: (s: LinkState) => void) {
  listeners.add(cb);
  cb(state);
  return () => void listeners.delete(cb);
}

let running: Promise<void> | null = null;

// Every step has a time limit. A step that never answered (a request lost when the app went to the
// background, a computer that vanished mid-reply) used to hold the sync open for good: the phone
// showed Syncing… until it was quit, and every later sync joined the stuck one.
const LOCAL_MS = 60_000;
const SEND_S = 120;

/** Syncs now (or joins the sync already running). */
export function syncWithComputer(): Promise<void> {
  running ??= (async () => {
    publish({ running: true });
    let received = 0;
    try {
      if (!(await within(phoneStatus(), LOCAL_MS, "The iPhone app")).paired) return;
      let reached = false;
      let error: string | null = null;
      try {
        for (let round = 0; round < 500; round++) {
          const out = await within(invoke<Outgoing>("sync_outgoing"), LOCAL_MS, `Reading this ${phoneWord()}'s changes`);
          const reply = await within(send<Reply>("sync", { cursor: out.cursor, changes: out.changes }, SEND_S), SEND_S * 1000 + 60_000, "Your computer");
          reached = true;
          received += await within(invoke<number>("sync_incoming", { upto: out.upto, reply }), LOCAL_MS, "Saving what your computer sent");
          if (!reply.more && !out.more) break;
        }
      } catch (e) {
        error = message(e);
      }
      // API keys after the rows, so a fresh phone has its intervals.icu connection row first. They
      // don't wait on the rows finishing, though: a first sync that stops partway still brings the
      // keys, as long as the computer answered.
      let keysError = state.keysError;
      if (reached) {
        keysError = null;
        const keys = await within(syncKeys(), SEND_S * 1000, "Your computer's API keys").catch((e: unknown) => {
          keysError = message(e);
          return 0;
        });
        if (keys) window.dispatchEvent(new CustomEvent("lactic:settings", { detail: "secrets" }));
      }
      const at = Date.now();
      if (!error) await setSetting(LAST_OK, at).catch(() => {});
      publish({ at, ok: error ? state.ok : at, error, received, keysError });
    } catch (e) {
      publish({ at: Date.now(), error: message(e), received });
    } finally {
      publish({ running: false });
      if (received) {
        await applySharedPrefs().catch(() => {});
        revalidatePath("/");
        // Onboarding, what the rider trains and the coach setup may have come across from the computer.
        for (const key of ["onboarding.done", "coach.setup", "sports"]) window.dispatchEvent(new CustomEvent("lactic:settings", { detail: key }));
      }
      running = null;
    }
  })();
  return running;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Forgets where the phone was in the computer's history (unpairing, or pairing anew). */
export async function resetLink() {
  await invoke("sync_forget");
}

const EVERY_MS = 2 * 60_000;

/** Keeps syncing while the app is open; returns a stop function. */
export function startLink(): () => void {
  void syncWithComputer();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") void syncWithComputer();
  }, EVERY_MS);
  const onVisible = () => {
    if (document.visibilityState === "visible") void syncWithComputer();
  };
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** The phone's and the computer's addresses, when the last try failed because they're on different networks. */
export function otherNetwork(error: string | null | undefined): { phone: string; computer: string } | null {
  const m = error?.match(/different networks: the (?:iPhone|iPad|phone) is (\S+), the computer is (.+?)\. Join/);
  return m ? { phone: m[1], computer: m[2] } : null;
}

// Today's "not synced since" banner on the phone.
providePhoneSync((cb) => onLinkState((s) => cb({ ok: s.ok, error: s.running ? null : s.error, otherNetwork: Boolean(otherNetwork(s.error)) })));
