// Settings for a paired phone, on both ends. On the computer: pair a phone (a QR code) and see
// or forget paired ones. On the phone: the computer it syncs with, and Apple Health or Health Connect.

import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { button, input, Pill, Result, Segmented } from "@/components/ui";
import { SwitchRow } from "@/components/switch";
import type { NoticeKind } from "@/lib/daily-notices";
import { ALERT_LEAD_PREF, ALERT_LEADS, ALERT_MODE_PREF, readLead, readMode, type AlertMode } from "@/lib/ride/interval-alerts";
import { localDate } from "@/lib/engine/activity";
import { invoke, listen, openExternal, os, phoneHealthName, phoneWord } from "~/platform/native";
import { getSetting, setSetting } from "~/settings/store";
import { connectHealth, healthError, syncPhoneHealth, WRITE_RIDES } from "./health";
import { readNotices, saveNotices, type NoticeSettings } from "./notices";
import { updateWidget, WIDGET_STATUS, type WidgetStatus } from "./widget";
import { onLinkState, otherNetwork, resetLink, syncWithComputer, type LinkState } from "./link";
import { pair, phoneStatus, readable, send, unpair, type PhoneStatus } from "./plugin";
import { IPHONE_BETA } from "@/lib/coach/app-guide";

interface Device {
  id: string;
  name: string;
  pairedAt: number;
  lastSeen: number | null;
}

interface ComputerStatus {
  devices: Device[];
  listening: boolean;
  port: number | null;
  computer: string;
  hosts?: string[];
}

interface Offer {
  url: string;
  expiresAt: number;
  hosts: string[];
  port: number;
}

export function ago(ms: number | null | undefined): string {
  if (!ms) return "never";
  const min = Math.round((Date.now() - ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 36) return `${h} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** A paired phone that hasn't synced for this long is worth a look: it usually syncs every few minutes while open. */
export const QUIET_MS = 3 * 3600_000;
export const quiet = (lastSeen: number | null | undefined) => Boolean(lastSeen && Date.now() - lastSeen > QUIET_MS);
/** The computer's first IPv4 address, the one a phone's Wi-Fi address should look like. */
export const ipv4 = (hosts: string[] | undefined) => hosts?.find((h) => /^\d+\.\d+\.\d+\.\d+$/.test(h)) ?? null;


// --- on the computer -------------------------------------------------------------------------------

/** `first`: in first-run setup, where the code shows right away and has a link to get the app. */
export function PairPhone({ first = false }: { first?: boolean } = {}) {
  const [status, setStatus] = useState<ComputerStatus | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paired, setPaired] = useState<string | null>(null);
  const [, tick] = useState(0);

  const refresh = () => void invoke<ComputerStatus>("phone_status").then(setStatus).catch(() => {});
  useEffect(() => {
    refresh();
    const stop = listen<{ name: string }>("phone:paired", (p) => {
      setOffer(null);
      setPaired(p.name);
      refresh();
    });
    const timer = setInterval(() => tick((n) => n + 1), 15_000);
    if (first) void start();
    return () => {
      void stop.then((s) => s());
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  useEffect(() => {
    if (!offer) return;
    const left = offer.expiresAt - Date.now();
    const t = setTimeout(() => setOffer(null), Math.max(0, left));
    return () => clearTimeout(t);
  }, [offer]);

  async function start() {
    setError(null);
    setPaired(null);
    try {
      setOffer(await invoke<Offer>("phone_pair_start"));
    } catch (e) {
      setError(readable(e).message);
    }
  }

  async function cancel() {
    setOffer(null);
    await invoke("phone_pair_cancel").catch(() => {});
  }

  async function forget(d: Device) {
    if (!window.confirm(`Unpair ${d.name}? It stops syncing with this computer. What's already on it stays there.`)) return;
    await invoke("phone_forget", { id: d.id }).catch((e) => setError(String(e)));
    refresh();
  }

  const trouble = offer && (
    <> In the browser on your phone, open{" "}
              {offer.hosts
                .filter((h) => /^\d/.test(h))
                .map((h, i) => (
                  <span key={h}>
                    {i > 0 && " or "}
                    <span className="num select-all font-medium text-ink">
                      http://{h}:{offer.port}/lactic/phone
                    </span>
                  </span>
                ))}
              . If it says Lactic is here, the network's fine. If it can't connect, check your Mac's firewall (System Settings → Network → Firewall) lets Lactic accept connections, and that the phone's address (in its Wi-Fi settings) starts with the same numbers as the one above. If not, they're on different networks, often from two routers or a guest Wi-Fi.
            </>
  );

  return (
    <div className="space-y-4 sm:col-span-2">
      {status?.devices.length ? (
        <ul className="divide-y divide-line rounded-md border border-line">
          {status.devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-medium">{d.name}</p>
                  {quiet(d.lastSeen) && <Pill tone="warning">Last synced {ago(d.lastSeen)}</Pill>}
                </div>
                {quiet(d.lastSeen) ? (
                  <p className="text-sm text-muted">
                    Check the phone is on this {os() === "macos" ? "Mac" : "computer"}&apos;s Wi-Fi{ipv4(status.hosts) ? ` (${ipv4(status.hosts)})` : ""}, then open Lactic on it.
                  </p>
                ) : (
                  <p className="text-sm text-muted">Last synced {ago(d.lastSeen)}</p>
                )}
              </div>
              <button type="button" className={button.small} onClick={() => void forget(d)}>
                Unpair
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {paired && <Result ok>{paired} is paired. {first ? "Your plan and settings are on their way to it." : "It's bringing your data across now."}</Result>}
      {offer ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          {/* A QR code needs dark on light, in either theme. */}
          <div className="w-48 flex-none rounded-lg bg-white p-3" aria-label="Pairing QR code" dangerouslySetInnerHTML={{ __html: renderSVG(offer.url, { border: 1 }) }} />
          <div className="space-y-3 text-sm">
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open Lactic on your phone.</li>
              <li>Tap <span className="font-medium">Pair with your computer</span> (or Settings → Your computer).</li>
              <li>Scan this code. {os() === "macos" ? "Keep your phone near this Mac with Wi-Fi on. An iPhone doesn't need to be on the same network." : "Your phone needs to be on the same Wi-Fi as this computer."}</li>
            </ol>
            {first && (
              <p>
                No app yet?{" "}
                <button type="button" className="font-medium underline underline-offset-2" onClick={() => void openExternal(IPHONE_BETA)}>
                  Get Lactic for iPhone
                </button>{" "}
                (TestFlight beta).
              </p>
            )}
            <p className="text-muted">The code works for 10 minutes and only once. Everything between the two goes straight from one to the other, encrypted.</p>
            {first ? (
              <details className="text-muted">
                <summary className="cursor-pointer">Not connecting?</summary>
                <div className="mt-2">{trouble}</div>
              </details>
            ) : (
              <p className="text-muted">Not connecting? {trouble}</p>
            )}
            {!first && (
              <button type="button" className={button.secondary} onClick={() => void cancel()}>
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        <button type="button" className={button.secondary} onClick={() => void start()}>
          {status?.devices.length ? "Pair another phone" : "Pair a phone"}
        </button>
      )}
      {error && <Result ok={false}>{error}</Result>}
    </div>
  );
}

// --- on the phone ------------------------------------------------------------------------------------

/** Opens the camera for the computer's QR code; resolves with the link it holds (null if cancelled). */
export async function scanPairingCode(): Promise<string | null> {
  const scanner = await import("@tauri-apps/plugin-barcode-scanner");
  let permission = await scanner.checkPermissions();
  if (permission !== "granted") permission = await scanner.requestPermissions();
  if (permission !== "granted") throw new Error(os() === "android" ? "Lactic needs the camera to scan the code. Allow it in Settings → Apps → Lactic → Permissions, or paste the link instead." : "Lactic needs the camera to scan the code. Allow it in the iPhone's Settings → Lactic, or paste the link instead.");
  const result = await scanner.scan({ windowed: false, formats: [scanner.Format.QRCode] });
  return result?.content ?? null;
}

/** Pieces of the database, in base64 characters (a multiple of 4), small enough for one request. */
const PIECE = 1 << 20;

/** What a phone used on its own brings to a computer that has its own plan: what it rode and measured. */
const KEEP_TABLES = [
  "activities", "activity_streams", "lift_sets", "ride_feedback", "intervals_uploads", "strava_uploads", "strava_connections", "ftp_history", "body_measurements", "health_days", "recovery_days", "custom_workouts", "workout_favorites", "virtual_routes",
  // Strava connected on the phone (its sign-in follows with the keys), so the computer posts from now on.
  // Events and their courses, breaks and race reports set up on the phone, and its check-ins up to today.
  "training_goals", "event_courses", "plan_breaks", "plan_extras", "race_reviews", "race_rivals", "plan_days",
];

/**
 * A phone set up on its own, pairing with a computer: a computer new to Lactic starts from this
 * phone's data, sent whole ("sent"). One that has its own takes the rides and measurements from the
 * phone in the sync that follows, and stays the plan and settings ("keep"). A phone that's new
 * itself just takes the computer's copy ("none").
 */
async function bringDataToComputer(onProgress: (fraction: number) => void): Promise<"sent" | "keep" | "none"> {
  if (!(await getSetting("onboarding.done", false))) return "none";
  const { fresh } = await send<{ fresh: boolean }>("status", {}, 15);
  if (!fresh) return "keep";
  const live = await invoke<string>("db_path");
  const copy = live.replace(/[^/\\]+$/, "lactic-to-computer.db");
  await invoke("db_backup", { to: copy });
  try {
    const data = await invoke<string>("file_read_base64", { path: copy });
    const n = Math.max(1, Math.ceil(data.length / PIECE));
    for (let i = 0; i < n; i++) {
      onProgress(i / n);
      await send("adopt", { i, n, data: data.slice(i * PIECE, (i + 1) * PIECE) }, 120);
    }
    onProgress(1);
    return "sent";
  } finally {
    await invoke("file_write_base64", { path: copy, data: "" }).catch(() => {});
  }
}

/** Scan (or paste) the computer's code and pair. */
export function PairWithComputer({ onPaired }: { onPaired?: (computer: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [link, setLink] = useState("");

  async function finish(url: string | null) {
    if (!url) return;
    setBusy(true);
    setError(null);
    try {
      // The first request on the network makes iOS ask to allow local network access, and fails
      // while it asks: try once more after a moment.
      const { computer } = await pair(url.trim()).catch(async () => {
        await new Promise((r) => setTimeout(r, 2500));
        return pair(url.trim());
      });
      const brought = await bringDataToComputer(setSending);
      await resetLink();
      if (brought === "keep") await invoke("sync_keep", { tables: KEEP_TABLES, through: localDate(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone) });
      onPaired?.(computer);
      void syncWithComputer();
    } catch (e) {
      setError(readable(e).message);
    } finally {
      setBusy(false);
      setSending(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button.primary} disabled={busy} onClick={() => void scanPairingCode().then(finish, (e) => setError(readable(e).message))}>
          {sending !== null ? `Sending your data… ${Math.round(sending * 100)}%` : busy ? "Pairing…" : "Scan the code"}
        </button>
        <button type="button" className={button.secondary} disabled={busy} onClick={() => setPasting((p) => !p)}>
          Paste the link
        </button>
      </div>
      {pasting && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void finish(link);
          }}
        >
          <input className="h-9 min-w-0 flex-1 rounded-md border border-control bg-surface px-3 text-sm" placeholder="https://lactic.fit/pair#…" value={link} onChange={(e) => setLink(e.target.value)} autoCapitalize="off" autoCorrect="off" />
          <button type="submit" className={button.secondary} disabled={busy || !link.trim()}>
            Pair
          </button>
        </form>
      )}
      {error && <Result ok={false}>{error}</Result>}
    </div>
  );
}

export function useLinkState(): LinkState | null {
  const [s, setS] = useState<LinkState | null>(null);
  useEffect(() => onLinkState(setS), []);
  return s;
}

export function ComputerLink() {
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const link = useLinkState();
  const refresh = () => void phoneStatus().then(setStatus).catch(() => {});
  useEffect(refresh, [link?.at]);

  if (!status) return null;
  if (!status.paired)
    return (
      <div className="space-y-3 sm:col-span-2">
        <p className="text-sm text-muted">On your computer, open Lactic → Settings → Phone and click Pair a phone. Then scan the code it shows.</p>
        <PairWithComputer onPaired={refresh} />
      </div>
    );

  async function forget() {
    if (!window.confirm(`Stop syncing with ${status!.paired!.computer}? Everything already on this ${phoneWord()} stays.`)) return;
    await unpair();
    await resetLink();
    refresh();
  }

  return (
    <div className="space-y-3 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-medium">{status.paired.computer}</p>
        {link?.running ? <Pill>Syncing…</Pill> : link?.error ? <Pill tone="warning">Not syncing</Pill> : <Pill tone="positive">Paired</Pill>}
      </div>
      <p className="text-sm text-muted">
        Last synced {at(link?.ok ?? status.paired.lastSentAt)}.{link?.error && link.at ? ` Tried ${at(link.at)}.` : ""}
      </p>
      {link?.error && <SyncTrouble error={link.error} />}
      {!link?.error && (
        <p className="text-sm text-muted">
          {os() === "android"
            ? "Your computer keeps the main copy; this phone syncs with it over Wi-Fi when they're on the same network and Lactic is open on both."
            : "Your computer keeps the main copy; this iPhone syncs with it directly when they're near each other, and through iCloud when they're apart, whenever Lactic is open on both."}
        </p>
      )}
      {link?.keysError && !link.error && (
        <p className="text-sm text-warning" role="status">
          API keys didn&apos;t come across: {link.keysError}
        </p>
      )}
      <p className="text-sm text-muted">
        Your plan, rides, settings and API keys (coach AI, intervals.icu) come across, so you only type a key once. Keys travel only on the direct encrypted link and stay in each device's keychain, never in iCloud. Theme, paired gear and the ride overlay stay per device.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button.secondary} disabled={link?.running} onClick={() => void syncWithComputer()}>
          {link?.error ? "Try again" : "Sync now"}
        </button>
        <button type="button" className={button.ghost} onClick={() => void forget()}>
          Unpair
        </button>
      </div>
    </div>
  );
}

/** A time today ("2:13 PM"), or a day and time before today. */
function at(ms: number | null | undefined): string {
  if (!ms) return "never";
  const d = new Date(ms);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(undefined, today ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Why the last sync failed, with what to do when the phone and computer are on different networks. */
export function SyncTrouble({ error }: { error: string }) {
  const net = otherNetwork(error);
  if (!net) return <p className="text-sm text-negative">{error}</p>;
  const computer = net.computer.split(", ").filter((h) => /^\d/.test(h)).join(", ") || net.computer;
  return (
    <div className="space-y-2 text-sm">
      <p className="text-negative">This {phoneWord()} is on a different Wi-Fi from your computer.</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        <dt className="text-muted">{phoneWord() === "iPhone" ? "iPhone" : "Phone"}</dt>
        <dd className="num">{net.phone}</dd>
        <dt className="text-muted">Computer</dt>
        <dd className="num">{computer}</dd>
      </dl>
      <p className="text-muted">Join the {phoneWord()} to the computer&apos;s Wi-Fi. A modem and a mesh system (like eero) often make two networks; putting the mesh in bridge mode makes them one.</p>
    </div>
  );
}

/** When the home screen, lock screen and Watch widgets last got today's numbers, or why not. */
function WidgetLine() {
  const [last, setLast] = useState<WidgetStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => void getSetting<WidgetStatus | null>(WIDGET_STATUS, null).then(setLast);
  useEffect(load, []);

  async function update() {
    setBusy(true);
    await updateWidget();
    load();
    setBusy(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className={last?.error ? "text-warning" : "text-muted"}>
        {!last ? "Widgets not updated yet." : last.error ? `Widgets not updated: ${last.error}` : `Widgets updated ${ago(Date.parse(last.at))}.`}
      </span>
      <button type="button" className={button.ghost} disabled={busy} onClick={() => void update()}>
        {busy ? "Updating…" : "Update widgets"}
      </button>
    </div>
  );
}

export function PhoneHealth() {
  const [status, setStatus] = useState<PhoneStatus | null>(null);
  const [writeRides, setWriteRides] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const refresh = () => void phoneStatus().then(setStatus).catch(() => {});
  useEffect(() => {
    refresh();
    void getSetting<boolean>(WRITE_RIDES, true).then(setWriteRides);
  }, []);

  if (!status) return null;
  const android = os() === "android";
  if (!status.healthAvailable && !(android && status.healthInstall))
    return <p className="text-sm text-muted sm:col-span-2">{phoneHealthName()} isn't available on this device.</p>;

  async function connect() {
    setBusy(true);
    setResult(null);
    try {
      await connectHealth();
      const latest = await syncPhoneHealth();
      setResult({ ok: true, message: latest ? `Connected. Latest ${latest}.` : "Connected. Nothing from last night yet." });
    } catch (e) {
      setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
      refresh();
    }
  }

  async function readNow() {
    setBusy(true);
    const latest = await syncPhoneHealth();
    const error = healthError();
    setResult(error ? { ok: false, message: error } : { ok: true, message: latest ? `Latest ${latest}.` : "Nothing new from Health." });
    setBusy(false);
    // A read can show iOS still has to ask about some types: the button becomes Connect.
    refresh();
  }

  return (
    <div className="space-y-3 sm:col-span-2">
      <p className="text-sm text-muted">
        {android
          ? "Lactic reads sleep, HRV, resting heart rate, breathing, heart rate, steps and VO2 max from Health Connect, and checks for new nights every 15 minutes or so. Samsung Health doesn't share HRV."
          : "Lactic reads sleep, HRV, resting heart rate, breathing, wrist temperature, heart rate, steps and VO2 max straight from Health, and picks up new nights on its own. No Shortcut needed."}
      </p>
      {status.healthAsked && !status.healthToAsk ? (
        <button type="button" className={button.secondary} disabled={busy} onClick={() => void readNow()}>
          {busy ? "Reading…" : "Read Health now"}
        </button>
      ) : (
        <button type="button" className={button.primary} disabled={busy} onClick={() => void connect()}>
          {busy ? "Connecting…" : android && status.healthInstall ? "Get Health Connect" : `Connect ${phoneHealthName()}`}
        </button>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={writeRides}
          onChange={(e) => {
            setWriteRides(e.target.checked);
            void setSetting(WRITE_RIDES, e.target.checked);
          }}
        />
        <span>
          {android ? "Save rides to Health Connect as cycling workouts" : "Save rides and weigh-ins to Health"}
          <span className="block text-muted">
            {android
              ? "With heart rate, power, cadence, distance and energy. A ride another app already put there is skipped, unless that copy has no heart rate and you recorded the ride in Lactic with it."
              : "Rides as cycling workouts with heart rate, power, cadence, distance and energy; weigh-ins from your scale as weight and body fat. Anything another app already put there is skipped, except a ride without heart rate that you recorded in Lactic with it."}
          </span>
        </span>
      </label>
      <WidgetLine />
      {status.healthAsked && (
        <p className="text-sm text-muted">
          {android ? "To change what Lactic can read or write, open Health Connect (in Settings, or its own app on older phones) → App permissions → Lactic." : "To change what Lactic can read or write, open the Health app → your picture → Apps → Lactic."}
        </p>
      )}
      {result && <Result ok={result.ok}>{result.message}</Result>}
    </div>
  );
}

/** Interval alerts: a chime and buzz before each change of target, over any app (interval-alerts.ts). */
export function IntervalAlertSetting() {
  const [mode, setMode] = useState<AlertMode | null>(null);
  const [lead, setLead] = useState<number | null>(null);
  useEffect(() => {
    setMode(readMode(readLocal(ALERT_MODE_PREF)));
    setLead(readLead(readLocal(ALERT_LEAD_PREF)));
  }, []);
  // iOS can't buzz for a notification without its sound: there it's a quiet banner.
  const quiet = os() === "ios" ? "Banner only" : "Vibration only";
  return (
    <div className="space-y-3 sm:col-span-2">
      <Segmented
        label="Interval alerts"
        fill
        options={[
          { value: "sound" as AlertMode, label: "Sound and vibration" },
          { value: "vibrate" as AlertMode, label: quiet },
          { value: "off" as AlertMode, label: "Off" },
        ]}
        value={mode}
        onChange={(v) => {
          setMode(v);
          writeLocal(ALERT_MODE_PREF, v);
        }}
      />
      {mode !== "off" && (
        <div className="space-y-2">
          <span className="block text-sm font-medium">Warn me</span>
          <Segmented
            label="Warn me"
            options={ALERT_LEADS.map((s) => ({ value: s as number, label: `${s} s before` }))}
            value={lead}
            onChange={(v) => {
              setLead(v);
              writeLocal(ALERT_LEAD_PREF, String(v));
            }}
          />
        </div>
      )}
    </div>
  );
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

// --- morning and evening notifications (notices.ts) -------------------------------------------------

const NOTICE_ROWS: { kind: NoticeKind; label: string; hint: string }[] = [
  { kind: "morning", label: "Morning", hint: "Recovery and today's workout" },
  { kind: "reminder", label: "Workout reminder", hint: "If today's workout isn't done" },
  { kind: "lastCall", label: "Last call", hint: "One more nudge later on" },
];

export function NoticeSettingsRows() {
  const [s, setS] = useState<NoticeSettings | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => void readNotices().then(setS), []);
  if (!s) return null;
  const change = async (kind: NoticeKind, part: Partial<NoticeSettings[NoticeKind]>) => {
    const next = { ...s, [kind]: { ...s[kind], ...part } };
    setS(next);
    const allowed = await saveNotices(next, part.on === true).catch(() => false);
    setBlocked(!allowed);
    void updateWidget();
  };
  return (
    <div className="space-y-4 sm:col-span-2">
      {NOTICE_ROWS.filter((r) => r.kind !== "lastCall" || s.reminder.on).map(({ kind, label, hint }) => (
        <div key={kind} className="flex items-center justify-between gap-3">
          <SwitchRow label={label} hint={hint} on={s[kind].on} onChange={(on) => void change(kind, { on })} />
          {s[kind].on && (
            <input
              type="time"
              aria-label={`${label} time`}
              value={s[kind].time}
              onChange={(e) => e.target.value && void change(kind, { time: e.target.value })}
              className={`${input} num w-32 flex-none`}
            />
          )}
        </div>
      ))}
      {blocked && <Result ok={false}>Notifications are off for Lactic in this {phoneWord()}'s settings.</Result>}
    </div>
  );
}
