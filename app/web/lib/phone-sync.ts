// How the phone app's sync with the computer is going, for Today. The phone shell provides it;
// elsewhere (the computer, the browser) nothing is known and nothing shows.

export interface PhoneSync {
  /** When a sync last went all the way through (ms). */
  ok: number | null;
  /** Why the last try failed, or null. */
  error: string | null;
  /** The last try failed because the phone and computer are on different networks. */
  otherNetwork: boolean;
}

type Subscribe = (cb: (s: PhoneSync) => void) => () => void;
let source: Subscribe = () => () => {};

export function providePhoneSync(subscribe: Subscribe) {
  source = subscribe;
}

export function watchPhoneSync(cb: (s: PhoneSync) => void): () => void {
  return source(cb);
}

/** Today points it out once a sync has failed and the last good one is this old. */
export const SYNC_QUIET_MS = 60 * 60_000;

/** The banner's words, or null when there's nothing to say. */
export function syncNotice(s: PhoneSync | null, now = Date.now()): string | null {
  if (!s?.error || (s.ok && now - s.ok < SYNC_QUIET_MS)) return null;
  const since = s.ok ? `Not synced since ${time(s.ok, now)}` : "Not synced with your computer yet";
  return s.otherNetwork ? `${since}: different Wi-Fi from your computer.` : `${since}.`;
}

function time(ms: number, now: number) {
  const d = new Date(ms);
  const today = d.toDateString() === new Date(now).toDateString();
  return d.toLocaleString("en-US", today ? { hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
}
