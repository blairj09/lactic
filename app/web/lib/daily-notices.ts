// The phone's own notifications: a morning look at recovery and the day's workout, and a reminder
// (and an optional last call) in the evening while a planned workout is still to ride. Worded here
// from the widget snapshot (widget-snapshot.ts), whose numbers are all the engine's, and scheduled
// by the phone (src/phone/notices.ts) as local notifications. Nothing goes through a server.
//
// Only the next 24 hours are ever scheduled, and every new snapshot replaces them, so a phone that
// stops hearing from Lactic goes quiet instead of sending an old plan.

import { addDays } from "./engine/pmc";
import type { WidgetDay, WidgetSnapshot } from "./widget-snapshot";

/** "HH:MM" on the phone's clock, or null when that notification is off. */
export interface NoticeTimes {
  morning: string | null;
  reminder: string | null;
  lastCall: string | null;
}

export const DEFAULT_TIMES = { morning: "07:00", reminder: "18:00", lastCall: "20:30" } as const;
export const NOTICES_OFF: NoticeTimes = { morning: null, reminder: null, lastCall: null };

export type NoticeKind = "morning" | "reminder" | "lastCall";

export interface DailyNotice {
  /** Stable for a kind and day, so a new list replaces the waiting one in place. */
  id: string;
  kind: NoticeKind;
  /** The rider's day it's about (YYYY-MM-DD). */
  day: string;
  /** Seconds since 1970. */
  at: number;
  title: string;
  body: string;
  /** Only while the workout is still to ride: the phone asks the computer just before, where it can. */
  unridden: boolean;
}

const HORIZON_S = 24 * 3600;

/** That day at that time on the phone's clock, in seconds since 1970; null for a time that doesn't read. */
export function timeOn(day: string, time: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!d || !t || Number(t[1]) > 23 || Number(t[2]) > 59) return null;
  return new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2])).getTime() / 1000;
}

/** The same pick all day, a different one most days. */
function pick<T>(list: readonly T[], day: string, salt = 0): T {
  let h = salt;
  for (const c of day) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return list[h % list.length];
}

const minutesOf = (d: WidgetDay) => (d.minutes ? `${d.minutes} min` : null);
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

/** The morning notification for `day`; `known` when last night's recovery is in the snapshot. */
export function morningNotice(snap: WidgetSnapshot, dayLine: WidgetDay, known: boolean): { title: string; body: string } {
  const tracked = snap.recoveryTracked !== false;
  const r = known && tracked ? snap.recovery : null;
  const scored = r && r.score !== null && r.word ? `${r.word} · ${Math.round(r.score)}` : null;
  const workout = `Today: ${dayLine.title}`;
  if (dayLine.state === "rest") return scored ? { title: scored, body: "Rest day. Enjoy it." } : { title: "Rest day", body: "Enjoy it." };
  if (dayLine.state === "event") return scored ? { title: scored, body: `Race day: ${dayLine.title}. Good luck!` } : { title: `Race day: ${dayLine.title}`, body: "Good luck!" };
  if (dayLine.state === "done") return { title: scored ?? "Ride done", body: "Today's ride is in. Nice work." };
  if (scored) return { title: scored, body: [join(workout, minutesOf(dayLine)), r?.reason].filter(Boolean).join("\n") };
  // Recovery tracked but last night not worked out yet: the app has it once it opens. (Not while
  // the baseline is still building: there's no score to open for.)
  const building = known && snap.recovery !== null && snap.recovery.score === null && snap.recovery.reason !== "Waiting for last night";
  if (tracked && !building) return { title: workout, body: join(minutesOf(dayLine), "tap for last night's recovery") };
  return { title: workout, body: dayLine.detail ?? "" };
}

const ANY_DAY: readonly ((w: string, min: string | null) => { title: string; body: string })[] = [
  (w, min) => ({ title: "Your bike is looking at you 👀", body: `${w} is still on for today.${min ? ` ${min}.` : ""}` }),
  (w, min) => ({ title: "Still riding today?", body: `${w} is waiting.${min ? ` ${min}.` : ""}` }),
  (w, min) => (min ? { title: `${min.replace(" min", " minutes")}. That's it.`, body: `${w}, then the couch is all yours.` } : { title: "Still riding today?", body: `${w}, then the couch is all yours.` }),
  (w) => ({ title: "The trainer misses you", body: `${w} is still on for today.` }),
  (w, min) => ({ title: "Legs ready?", body: `${join(w, min)}. Clip in?` }),
];

/**
 * The evening reminder. `today`: the snapshot is from that day, so the week, streak and recovery
 * are current; for tomorrow only the playful lines fit.
 */
export function reminderNotice(snap: WidgetSnapshot, dayLine: WidgetDay, day: string, today: boolean): { title: string; body: string } {
  const w = dayLine.title;
  const min = minutesOf(dayLine);
  const r = today && snap.recoveryTracked !== false ? snap.recovery : null;
  if (r && r.score !== null && r.word === "Under-recovered") return { title: "Taking it easy today?", body: "Recovery's low. A short spin, or move it to tomorrow." };
  const fits: { title: string; body: string }[] = [];
  if (today) {
    const streak = snap.streak ?? 0;
    if (streak >= 3) fits.push({ title: `${streak} rides in a row 🔥`, body: `Keep it going: ${join(w, min)}.` });
    const rides = snap.week?.rides;
    if (rides && rides.done >= 1 && rides.done < rides.planned) fits.push({ title: `${rides.done} of ${rides.planned} this week`, body: `${w} makes it ${rides.done + 1} of ${rides.planned}.` });
    if (r && r.score !== null && r.word === "Recovered") fits.push({ title: "You slept well. Use it.", body: `Recovered · ${Math.round(r.score)}. ${w} is waiting.` });
  }
  if (fits.length) return pick(fits, day);
  return pick(ANY_DAY, day)(w, min);
}

export function lastCallNotice(dayLine: WidgetDay): { title: string; body: string } {
  const min = minutesOf(dayLine);
  return { title: "Last call 🌙", body: min ? `Too late for ${min}? Move it to tomorrow, or spin easy.` : "Move it to tomorrow, or spin easy." };
}

/** Everything to schedule from this snapshot: the next 24 hours, nothing already gone by. */
export function dailyNotices(snap: WidgetSnapshot, times: NoticeTimes, now = new Date()): DailyNotice[] {
  const nowS = now.getTime() / 1000;
  const out: DailyNotice[] = [];
  const days: [string, WidgetDay | null | undefined, boolean][] = [
    [snap.day, snap.today, true],
    [addDays(snap.day, 1), snap.tomorrow, false],
  ];
  for (const [day, line, isToday] of days) {
    if (!line) continue;
    const add = (kind: NoticeKind, time: string | null, words: () => { title: string; body: string }, unridden: boolean) => {
      if (!time) return;
      const at = timeOn(day, time);
      if (at === null || at <= nowS + 1 || at > nowS + HORIZON_S) return;
      out.push({ id: `${kind}.${day}`, kind, day, at, ...words(), unridden });
    };
    // Last night's recovery is only known for the snapshot's own day.
    add("morning", times.morning, () => morningNotice(snap, line, isToday), false);
    if (line.state === "planned") {
      add("reminder", times.reminder, () => reminderNotice(snap, line, day, isToday), true);
      add("lastCall", times.lastCall, () => lastCallNotice(line), true);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
