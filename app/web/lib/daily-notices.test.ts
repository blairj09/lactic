import { describe, expect, it } from "vitest";
import { dailyNotices, morningNotice, reminderNotice, timeOn, type NoticeTimes } from "./daily-notices";
import type { WidgetDay, WidgetSnapshot } from "./widget-snapshot";

const sweetSpot: WidgetDay = { title: "Sweet spot 3×12", detail: "75 min · Sweet spot", state: "planned", minutes: 75 };
const rest: WidgetDay = { title: "Rest day", detail: null, state: "rest" };

function snap(over: Partial<WidgetSnapshot> = {}): WidgetSnapshot {
  return {
    v: 1,
    at: "2026-12-06T05:00:00Z",
    day: "2026-12-06",
    recovery: { score: 78, word: "Recovered", reason: "HRV above your normal", week: [] },
    metrics: [],
    sleepScore: null,
    signal: null,
    today: sweetSpot,
    exertion: null,
    recoveryTracked: true,
    tomorrow: rest,
    week: null,
    streak: 0,
    ...over,
  };
}

const ALL: NoticeTimes = { morning: "07:00", reminder: "18:00", lastCall: "20:30" };
const local = (day: string, time: string) => new Date(timeOn(day, time)! * 1000);

describe("morningNotice", () => {
  it("leads with recovery, then the workout and the reason", () => {
    expect(morningNotice(snap(), sweetSpot, true)).toEqual({ title: "Recovered · 78", body: "Today: Sweet spot 3×12 · 75 min\nHRV above your normal" });
  });

  it("sends to the app while last night isn't worked out", () => {
    expect(morningNotice(snap(), sweetSpot, false)).toEqual({ title: "Today: Sweet spot 3×12", body: "75 min · tap for last night's recovery" });
    const waiting = snap({ recovery: { score: null, word: null, reason: "Waiting for last night", week: [] } });
    expect(morningNotice(waiting, sweetSpot, true).body).toBe("75 min · tap for last night's recovery");
  });

  it("words rest days, race days and riders who don't track recovery", () => {
    expect(morningNotice(snap(), rest, true)).toEqual({ title: "Recovered · 78", body: "Rest day. Enjoy it." });
    expect(morningNotice(snap(), { title: "Gravel Fondo", detail: "Race day", state: "event" }, true).body).toBe("Race day: Gravel Fondo. Good luck!");
    expect(morningNotice(snap({ recoveryTracked: false }), sweetSpot, true)).toEqual({ title: "Today: Sweet spot 3×12", body: "75 min · Sweet spot" });
  });
});

describe("reminderNotice", () => {
  it("eases off when recovery is low", () => {
    const low = snap({ recovery: { score: 34, word: "Under-recovered", reason: null, week: [] }, streak: 6 });
    expect(reminderNotice(low, sweetSpot, low.day, true).title).toBe("Taking it easy today?");
  });

  it("uses what fits the day", () => {
    const s = snap({ streak: 5, recovery: null, week: { label: null, days: [], rides: { done: 3, planned: 4 }, time: { done: "3h", planned: "5h", share: 0.6 } } });
    const titles = new Set(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"].map((d) => reminderNotice(s, sweetSpot, d, true).title));
    expect([...titles].every((t) => t === "5 rides in a row 🔥" || t === "3 of 4 this week")).toBe(true);
    expect(titles.size).toBe(2);
  });

  it("rotates playful lines otherwise, the same all day", () => {
    const s = snap({ recovery: null });
    const a = reminderNotice(s, sweetSpot, "2026-12-06", true);
    expect(reminderNotice(s, sweetSpot, "2026-12-06", true)).toEqual(a);
    expect(a.body).toContain("Sweet spot 3×12");
    const seen = new Set(Array.from({ length: 14 }, (_, i) => reminderNotice(s, sweetSpot, `2026-12-${String(i + 1).padStart(2, "0")}`, true).title));
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe("dailyNotices", () => {
  it("schedules the rest of today and tomorrow morning, within 24 hours", () => {
    const n = dailyNotices(snap(), ALL, local("2026-12-06", "06:00"));
    expect(n.map((x) => x.id)).toEqual(["morning.2026-12-06", "reminder.2026-12-06", "lastCall.2026-12-06"]);
    expect(n[1]).toMatchObject({ unridden: true, at: timeOn("2026-12-06", "18:00") });
    // Tomorrow is a rest day: its morning only, once it's within a day.
    const late = dailyNotices(snap(), ALL, local("2026-12-06", "19:00"));
    expect(late.map((x) => x.id)).toEqual(["lastCall.2026-12-06", "morning.2026-12-07"]);
    expect(late[1]).toMatchObject({ title: "Rest day", body: "Enjoy it." });
  });

  it("skips reminders once the ride is done, and anything turned off", () => {
    const done = snap({ today: { title: "Ride done", detail: "60 min · 50 TSS", state: "done" } });
    expect(dailyNotices(done, ALL, local("2026-12-06", "12:00")).map((x) => x.id)).toEqual(["morning.2026-12-07"]);
    expect(dailyNotices(snap(), { morning: "07:00", reminder: null, lastCall: null }, local("2026-12-06", "06:00")).map((x) => x.kind)).toEqual(["morning"]);
  });

  it("words tomorrow's morning without recovery, since last night hasn't happened", () => {
    const s = snap({ tomorrow: sweetSpot });
    const n = dailyNotices(s, ALL, local("2026-12-06", "21:00"));
    expect(n.find((x) => x.id === "morning.2026-12-07")).toMatchObject({ title: "Today: Sweet spot 3×12", body: "75 min · tap for last night's recovery" });
  });
});
