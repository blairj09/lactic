// The phone's morning and evening notifications (web/lib/daily-notices.ts words them). Rescheduled
// with every widget snapshot, which is written after each Health read, sync and change in the app,
// so they follow the latest synced plan. Which ones are on, and when, is this phone's own setting
// ("phone." never syncs): a rider with an iPhone and an Android phone picks per phone.

import { dailyNotices, DEFAULT_TIMES, type NoticeKind, type NoticeTimes } from "@/lib/daily-notices";
import type { WidgetSnapshot } from "@/lib/widget-snapshot";
import { getSetting, setSetting } from "~/settings/store";
import { dailyTapped, noticesPermission, scheduleDaily } from "./plugin";

export const NOTICES_SETTING = "phone.notices";

export type NoticeSettings = Record<NoticeKind, { on: boolean; time: string }>;

export const DEFAULT_NOTICES: NoticeSettings = {
  morning: { on: false, time: DEFAULT_TIMES.morning },
  reminder: { on: false, time: DEFAULT_TIMES.reminder },
  lastCall: { on: false, time: DEFAULT_TIMES.lastCall },
};

export async function readNotices(): Promise<NoticeSettings> {
  const saved = await getSetting<Partial<NoticeSettings> | null>(NOTICES_SETTING, null);
  return { ...DEFAULT_NOTICES, ...(saved ?? {}) };
}

export const noticeTimes = (s: NoticeSettings): NoticeTimes => ({
  morning: s.morning.on ? s.morning.time : null,
  reminder: s.reminder.on ? s.reminder.time : null,
  // The last call only follows a reminder.
  lastCall: s.reminder.on && s.lastCall.on ? s.lastCall.time : null,
});

/** Replaces the waiting notifications with ones from this snapshot. */
export async function scheduleNotices(snapshot: WidgetSnapshot): Promise<void> {
  const times = noticeTimes(await readNotices());
  await scheduleDaily(dailyNotices(snapshot, times));
}

/** Saves the settings; turning one on asks for notification permission first. False: not allowed. */
export async function saveNotices(next: NoticeSettings, turnedOn: boolean): Promise<boolean> {
  await setSetting(NOTICES_SETTING, next);
  return turnedOn ? (await noticesPermission()).allowed : true;
}

/** Opening the app from a morning or evening notification goes to Today. */
export async function openTodayIfTapped(): Promise<void> {
  if ((await dailyTapped().catch(() => ({ tapped: false }))).tapped) location.hash = "#/";
}
