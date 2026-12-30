import { addDays } from "../engine/pmc";
import { describe, expect, it } from "vitest";
import { resolveChange } from "./changes";
import { coachChat, morningBrief, planWeek, summarize } from "./chat";
import type { ChatMessage } from "./openrouter";
import { data, plan, state } from "./fixture";
import { libraryFits, WORKOUT_LIBRARY } from "../engine/workout-library";
import { runTool, status } from "./tools";
import { NO_EXPERIMENTS, setCurrentExperiments } from "../experiments";

const call = (name: string, args: unknown, id = name): ChatMessage => ({
  role: "assistant",
  content: null,
  tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
});
const say = (content: string): ChatMessage => ({ role: "assistant", content });

describe("coach tools", () => {
  it("reads rides in the athlete's time zone", () => {
    const rides = JSON.parse(runTool(data, "get_rides", {}).content);
    expect(rides.rides[0]).toMatchObject({ id: "r1", date: "2026-10-27", stress: 74, normalizedWatts: 215 });
    expect(JSON.parse(runTool(data, "get_rides", { from: "2026-10-28" }).content).count).toBe(0);
  });

  it("reports power per kg from the engine's curve", () => {
    const power = JSON.parse(runTool(data, "get_power", {}).content);
    expect(power.bestPower.find((p: { duration: string }) => p.duration === "20min")).toMatchObject({ watts: 240, wattsPerKg: 3.2 });
  });

  it("gives imperial riders lb and miles to quote, so it never converts", () => {
    const metric = JSON.parse(runTool(data, "get_athlete", {}).content);
    expect(metric.weightLb).toBeUndefined();
    const imperial = { ...data, units: "imperial" as const };
    expect(JSON.parse(runTool(imperial, "get_athlete", {}).content).weightLb).toBe(Math.round(metric.weightKg * 2.20462 * 10) / 10);
    const ride = JSON.parse(runTool(imperial, "get_rides", {}).content).rides[0];
    if (ride.km !== null) expect(ride.miles).toBeCloseTo(ride.km / 1.609344, 0);
  });

  it("returns errors as text the coach can act on", () => {
    expect(runTool(data, "get_ride", { id: "nope" }).content).toMatch(/^Error: No ride/);
    expect(runTool(data, "get_rides", { from: "last week" }).content).toMatch(/^Error: Dates/);
  });

  it("only proposes options the engine offers", () => {
    expect(runTool(data, "propose_day_change", { date: "2026-10-31", option_id: "doubleDay", reason: "x" }).content).toMatch(/^Error/);
    const ok = runTool(data, "propose_day_change", { date: "2026-10-31", option_id: "rest", reason: "Travelling" });
    expect(ok.proposal).toMatchObject({ change: { kind: "day", date: "2026-10-31", option: "rest" }, reason: "Travelling", status: "pending" });
    expect(ok.proposal!.summary).toMatch(/Sat, Oct 31: .* → Rest/);
    expect(ok.proposal!.workout).toBeUndefined();
  });

  it("won't change past days or days too far ahead", () => {
    expect(() => resolveChange(state, { kind: "reset", date: "2026-10-28" })).toThrow(/Past/);
    expect(() => resolveChange(state, { kind: "reset", date: "2026-12-30" })).toThrow(/next/);
  });

  it("swaps two days", () => {
    const effect = resolveChange(state, { kind: "swap", date: "2026-10-30", otherDate: "2026-10-31" });
    const sat = plan.weeks[0].days[5].session;
    expect(effect).toMatchObject({ kind: "days", days: [{ date: "2026-10-30", session: sat }, { date: "2026-10-31", session: null }] });
  });

  it("previews new hours with the engine", () => {
    const effect = resolveChange(state, { kind: "availability", availability: [0, 90, 90, 90, 0, 240, 180] });
    expect(effect.kind).toBe("settings");
    expect(effect.summary).toMatch(/Hours available 8\.5 → 11\.5 a week/);
  });
});

describe("coach chat", () => {
  it("answers after reading data, passing status and history", async () => {
    const seen: ChatMessage[][] = [];
    const replies = [call("get_rides", { limit: 1 }), say("Solid sweet spot yesterday: 74 TSS.")];
    const statuses: string[] = [];
    const reply = await coachChat(async (m) => (seen.push([...m]), replies.shift()!), data, [{ role: "user", content: "How did my last ride go?" }], "", {
      onStatus: (s) => statuses.push(s),
    });
    expect(reply).toEqual({ message: "Solid sweet spot yesterday: 74 TSS.", proposals: [], memory: [], picks: [] });
    expect(seen[0][0].content).toContain('"ftp":250');
    expect(seen[0].at(-1)).toEqual({ role: "user", content: "How did my last ride go?" });
    expect(seen[1].at(-1)!.content).toContain("Sweet spot 3 x 12");
    expect(statuses).toEqual(["Looking at your rides"]);
  });

  it("collects proposals once each", async () => {
    const replies = [
      call("propose_swap", { date: "2026-10-30", other_date: "2026-10-31", reason: "Busy Saturday" }),
      call("propose_swap", { date: "2026-10-30", other_date: "2026-10-31", reason: "Busy Saturday" }, "again"),
      say("I've proposed swapping Friday and Saturday."),
    ];
    const reply = await coachChat(async () => replies.shift()!, data, [{ role: "user", content: "Busy Saturday" }]);
    expect(reply.proposals).toHaveLength(1);
    expect(reply.proposals[0].change).toEqual({ kind: "swap", date: "2026-10-30", otherDate: "2026-10-31" });
  });

  it("asks for an answer after an empty reply, and gives up eventually", async () => {
    const replies = [say(""), say("Here you go.")];
    expect((await coachChat(async () => replies.shift()!, data, [{ role: "user", content: "hi" }])).message).toBe("Here you go.");
    await expect(coachChat(async () => say(""), data, [{ role: "user", content: "hi" }])).rejects.toThrow();
  });
});

describe("coach memory and summary", () => {
  it("saves and forgets facts after checking them", async () => {
    const withMemory = { ...data, memory: [{ id: "m1", fact: "Left knee sore on long rides", source: "coach" as const }] };
    const seen: ChatMessage[][] = [];
    const replies = [
      { role: "assistant" as const, content: null, tool_calls: [
        { id: "a", type: "function" as const, function: { name: "remember", arguments: JSON.stringify({ fact: "Prefers rides before 7am" }) } },
        { id: "b", type: "function" as const, function: { name: "remember", arguments: JSON.stringify({ fact: "left knee sore on long rides" }) } },
        { id: "c", type: "function" as const, function: { name: "forget", arguments: JSON.stringify({ id: "m1" }) } },
        { id: "d", type: "function" as const, function: { name: "forget", arguments: JSON.stringify({ id: "nope" }) } },
      ] },
      say("Noted."),
    ];
    const reply = await coachChat(async (m) => (seen.push([...m]), replies.shift()!), withMemory, [{ role: "user", content: "Knee's fine now. I ride early." }], "They asked about base training.");
    expect(reply.memory).toEqual([{ op: "add", fact: "Prefers rides before 7am" }, { op: "remove", id: "m1" }]);
    expect(seen[0][0].content).toContain("m1: Left knee sore on long rides");
    expect(seen[0][0].content).toContain("Summary of your earlier conversation:\nThey asked about base training.");
    expect(seen[1].slice(-4).map((m) => m.content)).toEqual([expect.stringContaining("saved"), "Already saved.", expect.stringContaining("forgotten"), expect.stringMatching(/^Error: No saved fact/)]);
  });

  it("folds messages into the summary", async () => {
    let prompt = "";
    const summary = await summarize(async (m) => ((prompt = m[1].content!), say("They want to peak in March.")), "Old summary.", [
      { role: "user", content: "When should I peak?", createdAt: "2026-10-01T10:00:00Z" },
      { role: "assistant", content: "March.", kind: "brief" },
    ]);
    expect(summary).toBe("They want to peak in March.");
    expect(prompt).toContain("Current summary:\nOld summary.");
    expect(prompt).toContain("[2026-10-01] Athlete: When should I peak?");
    expect(prompt).toContain("(brief) Coach: March.");
  });

  it("streams text and drops thinking aloud before tool calls", async () => {
    const events: string[] = [];
    const replies = [
      { role: "assistant" as const, content: "Let me look.", tool_calls: [{ id: "x", type: "function" as const, function: { name: "get_rides", arguments: "{}" } }] },
      say("All good."),
    ];
    await coachChat(
      async (_m, _t, onText) => {
        const r = replies.shift()!;
        if (r.content) onText?.(r.content);
        return r;
      },
      data,
      [{ role: "user", content: "hi" }],
      "",
      { onTurn: () => events.push("reset"), onText: (d) => events.push(d) },
    );
    expect(events).toEqual(["reset", "Let me look.", "reset", "All good."]);
  });
});

describe("morning brief", () => {
  it("reads data and can propose changes, but can't save memory", async () => {
    let tools: unknown[] = [];
    const replies = [
      call("get_day_options", { date: "2026-10-29" }),
      call("propose_day_change", { date: "2026-10-29", option_id: "recovery", reason: "Poor sleep" }),
      call("suggest_today", { option_id: "recovery" }),
      say("Recovery is low, so I've suggested a recovery spin today."),
    ];
    const reply = await morningBrief(async (_m, t) => ((tools = t), replies.shift()!), data, []);
    expect(reply.message).toMatch(/recovery spin/);
    expect(reply.proposals).toHaveLength(1);
    expect(reply.proposals[0].change).toMatchObject({ kind: "day", date: "2026-10-29", option: "recovery" });
    const names = (tools as { function: { name: string } }[]).map((t) => t.function.name);
    expect(names).toEqual(expect.arrayContaining(["get_rides", "get_plan", "propose_day_change", "propose_availability"]));
    expect(names.some((n) => n === "remember" || n === "forget")).toBe(false);
  });

  it("sees today's weigh-in in the status", async () => {
    let system = "";
    const weighed = { ...data, body: [{ id: "b", measuredAt: new Date("2026-10-29T15:00:00Z"), weightKg: 74.62, bodyFatPercent: 14.04, bmi: 23, fatFreeMassKg: 64 }] };
    await morningBrief(async (m) => ((system = m[0].content!), say("Weighed in at 74.6 kg.")), weighed, []);
    expect(system).toContain('"weighInToday":{"weightKg":74.6,"bodyFatPercent":14}');
  });
  it("asks once for today's suggestion when the brief leaves it out, so the brief and the marked option agree", async () => {
    const seen: ChatMessage[][] = [];
    const replies = [say("Take the day off."), call("suggest_today", { option_id: "rest" }), say("Take the day off; sleep is short.")];
    const reply = await morningBrief(async (m) => (seen.push([...m]), replies.shift()!), data, []);
    expect(seen[1].at(-1)?.content).toMatch(/haven't called suggest_today/);
    expect(reply).toMatchObject({ today: "rest", message: "Take the day off; sleep is short." });
    // Asked once: a second answer without it stands.
    const again = [say("Ride it as planned."), say("Ride it as planned.")];
    expect((await morningBrief(async () => again.shift()!, data, [])).message).toBe("Ride it as planned.");
  });

  it("keeps the brief, not the closing line the coach adds after marking today", async () => {
    const written = "Recovery is normal at 54 and form is +4. Today's threshold set builds toward the State Champs. Ride it as planned.";
    const withCall = (content: string): ChatMessage => ({ ...call("suggest_today", { option_id: "asPlanned" }), content });
    const wrap = "Brief's set — today's marked as planned. Anything else before you head out?";
    // Written alongside the tool call, then wrapped up.
    let replies = [withCall(written), say(wrap)];
    expect((await morningBrief(async () => replies.shift()!, data, [])).message).toBe(written);
    // Written first, nudged to mark today, then wrapped up.
    replies = [say(written), call("suggest_today", { option_id: "asPlanned" }), say(wrap)];
    expect((await morningBrief(async () => replies.shift()!, data, [])).message).toBe(written);
    // Never written: asked once for the brief itself.
    const seen: ChatMessage[][] = [];
    replies = [call("suggest_today", { option_id: "asPlanned" }), say(wrap), say(written)];
    const asked = await morningBrief(async (m) => (seen.push([...m]), replies.shift()!), data, []);
    expect(seen[2].at(-1)?.content).toMatch(/Reply with the brief itself/);
    expect(asked.message).toBe(written);
  });

  it("never offers mid-ride changes it can't make", async () => {
    let system = "";
    await morningBrief(async (m) => ((system = m[0].content!), call("suggest_today", { option_id: "asPlanned" })), data, []).catch(() => {});
    expect(system).toMatch(/never offer to adjust it then/);
    expect(system).toMatch(/must say the same thing/);
    expect(system).not.toMatch(/Adaptive workouts is on/);
    setCurrentExperiments({ ...NO_EXPERIMENTS, adaptive_workouts: true });
    try {
      await morningBrief(async (m) => ((system = m[0].content!), say("Ride it.")), data, []);
      expect(system).toMatch(/Adaptive workouts is on/);
    } finally {
      setCurrentExperiments(NO_EXPERIMENTS);
    }
  });

  it("reads how the athlete feels and suggests one of today's options", async () => {
    const felt = {
      ...data,
      state: {
        ...state,
        todayStored: {
          day: "2026-10-29",
          planned: null,
          chosen: null,
          checkin: { feel: 2, sick: false, minutes: 40, notes: "Legs heavy", recovery: null, form: -5, recommended: "rest" as const, reasons: [], coach: null, at: "2026-10-29T14:00:00Z" },
          activityId: null,
          feelAfter: null,
        },
      },
    };
    let system = "";
    const replies = [call("suggest_today", { option_id: "harder" }), call("suggest_today", { option_id: "recovery" }, "again"), say("Heavy legs: spin easy for 40 minutes.")];
    const reply = await morningBrief(async (m) => ((system = m[0].content!), replies.shift()!), felt, []);
    expect(system).toContain('"checkin":{"felt":"Tired","minutesAvailable":40,"note":"Legs heavy"}');
    expect(reply.today).toBe("recovery");
    expect(runTool(felt, "suggest_today", { option_id: "harder" }).content).toMatch(/^Error: option_id must be one of recovery, rest/);
  });

  it("has nothing to suggest once today is settled", () => {
    const chosen = { ...data, state: { ...state, todayStored: { day: "2026-10-29", planned: null, chosen: { option: "rest" as const, session: null }, checkin: null, activityId: null, feelAfter: null } } };
    expect(runTool(chosen, "suggest_today", { option_id: "rest" }).content).toMatch(/settled/);
  });
});

describe("extra session proposals", () => {
  it("adds strength, core or yoga to a day, and refuses bad ones", () => {
    const day = addDays(state.today, 2);
    const effect = resolveChange(state, { kind: "extra", date: day, extra: "yoga", minutes: 20, via: "fitness_plus" });
    expect(effect).toMatchObject({ kind: "extra", via: "fitness_plus", position: "after", minutes: 20 });
    expect(effect.summary).toMatch(/add Fitness\+ flexibility 20 min after the ride/);
    expect(() => resolveChange(state, { kind: "extra", date: addDays(state.today, -1), extra: "core", minutes: 15 })).toThrow(/Pick a day/);
    expect(() => resolveChange(state, { kind: "extra", date: day, extra: "core", minutes: 2 })).toThrow(/Minutes/);
  });
  it("adds a run from the library, which sets its minutes", () => {
    const day = addDays(state.today, 2);
    const effect = resolveChange(state, { kind: "extra", date: day, extra: "run", minutes: 0, run: "easy-40", via: "fitness_plus" });
    expect(effect).toMatchObject({ extra: "run", minutes: 40, via: "lactic", run: { id: "easy-40" } });
    expect(() => resolveChange(state, { kind: "extra", date: day, extra: "run", minutes: 30 })).toThrow(/Pick a run/);
  });
});

describe("break proposals", () => {
  it("works out a break and its effect, and refuses bad ones", () => {
    const effect = resolveChange(state, { kind: "break", break: { start: "2026-11-09", end: "2026-11-13", kind: "travel", riding: "off", note: "Work trip" } });
    expect(effect.kind).toBe("break");
    expect(effect.summary).toMatch(/Travel break Mon, Nov 9 to Fri, Nov 13, off the bike/);
    expect(() => resolveChange(state, { kind: "break", break: { start: "2026-10-01", end: "2026-10-05", kind: "travel", riding: "off" } })).toThrow(/over/);
    expect(() => resolveChange(state, { kind: "break", break: { start: "2026-11-09", end: "2026-11-13", kind: "travel", riding: "limited" } })).toThrow(/minutes/);
  });

  it("gets the engine's race-day plan in the status on an event day", async () => {
    const goal = { id: "g", name: "UTCX Art Dye", date: "2026-10-29", priority: "B" as const, kind: "cyclocross" as const };
    const days = plan.weeks.map((w) => ({ ...w, days: w.days.map((d) => (d.date === "2026-10-29" ? { ...d, role: "event" as const, goal, session: null } : d)) }));
    const race = { ...data, state: { ...state, plan: { ...plan, weeks: days } } };
    let system = "";
    await morningBrief(async (m) => ((system = m[0].content!), say("Go hard off the line.")), race, []);
    expect(system).toContain('"raceToday":{"name":"UTCX Art Dye","kind":"Cyclocross","priority":"B","minutes":50');
    expect(system).toContain('"watts":"245-265"');
  });
});

describe("workout structures in the chat", () => {
  it("lists structures with targets and proposes one with targets set", () => {
    const list = JSON.parse(runTool(data, "get_workouts", { zone: "threshold" }).content);
    expect(list.workouts.map((w: { id: string }) => w.id)).toContain("threshold-overunder");
    const day = data.state.plan.weeks.flatMap((w) => w.days).find((d) => d.date > data.state.today && d.role === "key")!;
    const result = runTool(data, "propose_workout", { date: day.date, workout_id: "threshold-overunder", targets: { over: 108 }, reason: "Race-like" });
    expect(result.proposal?.change).toMatchObject({ kind: "workout", template: "threshold-overunder", tweaks: { over: 1.08 } });
    expect(result.proposal?.summary).toContain("Over-unders");
    expect(result.proposal?.workout?.workout.segments.length).toBeGreaterThan(2);
    expect(result.proposal?.workout?.ftp).toBe(data.state.athlete.ftp);
    expect(runTool(data, "propose_workout", { date: day.date, workout_id: "threshold-overunder", targets: { over: 200 }, reason: "x" }).content).toMatch(/Error/);
  });
});

describe("fixed workouts and favorites in the chat", () => {
  const customs = [{ id: "c1", workout: { name: "My threshold 2 x 20", segments: [{ kind: "steady" as const, duration: 600, target: 0.6 }, { kind: "steady" as const, duration: 1200, target: 1 }, { kind: "steady" as const, duration: 300, target: 0.5 }, { kind: "steady" as const, duration: 1200, target: 1 }, { kind: "steady" as const, duration: 300, target: 0.5 }] }, updatedAt: "2026-10-01T00:00:00Z" }];
  const withFavorites = { ...data, state: { ...data.state, favorites: ["custom:c1", "library:threshold-2x20"], customWorkouts: customs } };

  it("lists starter and my workouts with favorites first", () => {
    const list = JSON.parse(runTool(withFavorites, "get_workouts", { zone: "threshold" }).content);
    expect(list.workouts.length).toBeGreaterThan(0);
    expect(list.fixed.slice(0, 2).map((w: { id: string }) => w.id).sort()).toEqual(["custom:c1", "library:threshold-2x20"]);
    expect(list.fixed[0].favorite).toBe(true);
    expect(list.fixed.find((w: { id: string }) => w.id === "custom:c1")).toMatchObject({ mine: true, zone: "Threshold" });
    expect(list.fixed.every((w: { zone: string }) => w.zone === "Threshold")).toBe(true);
  });

  it("proposes a fixed workout as it is", () => {
    const day = withFavorites.state.plan.weeks.flatMap((w) => w.days).find((d) => d.date > data.state.today && d.role === "key")!;
    const result = runTool(withFavorites, "propose_workout", { date: day.date, workout_id: "custom:c1", reason: "One you liked" });
    expect(result.proposal?.change).toEqual({ kind: "fixed", date: day.date, workout: "custom:c1" });
    expect(result.proposal?.summary).toContain("My threshold 2 x 20");
    expect(runTool(withFavorites, "propose_workout", { date: day.date, workout_id: "library:nope", reason: "x" }).content).toMatch(/Error/);
  });
});

describe("weekly workout picks", () => {
  const keyDays = () => data.state.basePlan.weeks.flatMap((w) => w.days).filter((d) => d.date >= data.state.today && d.role === "key");

  it("keeps the coach's picks that fit and turns away ones from the wrong zone", async () => {
    const [day] = keyDays();
    const zone = day.session!.zone;
    const right = zone === "sweetSpot" ? "sweetSpot-surges" : zone === "threshold" ? "threshold-overunder" : zone === "tempo" ? "tempo-bursts" : zone === "vo2max" ? "vo2max-3030" : "anaerobic-attacks";
    const wrong = zone === "vo2max" ? "threshold-overunder" : "vo2max-3030";
    const replies = [
      call("pick_workout", { date: day.date, workout_id: wrong, reason: "x" }),
      call("pick_workout", { date: day.date, workout_id: right, reason: "Race-like surges for the cross season." }),
      say("Surges this week to get ready for racing."),
    ];
    const seen: ChatMessage[][] = [];
    const reply = await planWeek(async (messages) => (seen.push([...messages]), replies.shift()!), data, [day]);
    expect(seen[1].at(-1)!.content).toMatch(/^Error: .*pick a/);
    expect(reply.picks).toEqual([{ date: day.date, template: right, tweaks: undefined, reason: "Race-like surges for the cross season." }]);
    expect(reply.message).toContain("Surges");
    expect(seen[0][1].content).toContain(day.date);
  });

  it("picks a fixed workout that fits a key day, and explains one that doesn't", async () => {
    const day = keyDays().find((d) => libraryFits(d.session!.zone, d.session!.level, d.session!.duration).length)!;
    const fit = libraryFits(day.session!.zone, day.session!.level, day.session!.duration)[0];
    const misfit = WORKOUT_LIBRARY.find((w) => w.zone !== day.session!.zone && w.category !== "tests")!;
    const replies = [call("pick_workout", { date: day.date, workout_id: `library:${misfit.id}`, reason: "x" }), call("pick_workout", { date: day.date, workout_id: `library:${fit.id}`, reason: "One you liked." }), say("Done.")];
    const seen: ChatMessage[][] = [];
    const reply = await planWeek(async (messages) => (seen.push([...messages]), replies.shift()!), data, [day]);
    expect(seen[1].at(-1)!.content).toMatch(/^Error: .*doesn't fit/);
    expect(reply.picks).toEqual([{ date: day.date, template: `library:${fit.id}`, reason: "One you liked." }]);
  });

  it("only offers reading tools and pick_workout", async () => {
    let tools: { function: { name: string } }[] = [];
    await planWeek(async (_m, t) => ((tools = t as typeof tools), say("Done.")), data, keyDays().slice(0, 1));
    const names = tools.map((t) => t.function.name);
    expect(names).toContain("pick_workout");
    expect(names).toContain("get_workouts");
    expect(names.some((n) => n.startsWith("propose_"))).toBe(false);
  });
  it("writes last week's review in the same run, from the engine's numbers", async () => {
    const review = {
      start: "2026-10-19",
      end: "2026-10-25",
      planned: 400,
      done: 350,
      rides: 4,
      seconds: 5.5 * 3600,
      marks: { done: 3, partial: 1, moved: 0, missed: 1, unplanned: 0, free: 0 },
      felt: { tooEasy: 0, right: 2, tooHard: 1, failed: 0 },
      rpe: 7,
      levels: [{ zone: "threshold" as const, from: 3, to: 3.6 }],
      fitness: 55,
      fitnessChange: 2,
      form: -4,
    };
    const seen: ChatMessage[][] = [];
    const reply = await planWeek(async (messages) => (seen.push([...messages]), say("350 of 400 TSS last week.")), data, [], "", {}, review);
    const prompt = seen[0][1].content as string;
    expect(prompt).toMatch(/No key days to plan/);
    expect(JSON.parse(prompt.split("Last week's review:\n")[1])).toMatchObject({ plannedStress: 400, doneStress: 350, hours: 5.5, howSessionsFelt: { "About right": 2, "Too hard": 1 }, levelsMoved: [{ zone: "Threshold", from: 3, to: 3.6 }] });
    expect(reply.message).toBe("350 of 400 TSS last week.");
  });
});

describe("app tools in the chat", () => {
  it("runs the app's tools when the shell has registered them, and keeps their proposals", async () => {
    const { registerAppTools } = await import("./app-tools");
    const ran: string[] = [];
    registerAppTools({
      tools: [{ type: "function", function: { name: "check_app", description: "", parameters: { type: "object", properties: {} } } }],
      status: { check_app: "Checking the app" },
      apply: async () => "Done.",
      run: async (name) => {
        ran.push(name);
        return {
          content: "{}",
          proposal: { change: { kind: "app", setting: { setting: "power_source", value: "trainer" } }, summary: "Power source: trainer (now power meter)", reason: "", status: "pending" },
        };
      },
    });
    const offered: string[][] = [];
    const replies = [call("check_app", {}), say("Turn simulated gear off.")];
    const statuses: string[] = [];
    const reply = await coachChat(
      async (_m, tools) => (offered.push((tools as { function: { name: string } }[]).map((t) => t.function.name)), replies.shift()!),
      data,
      [{ role: "user", content: "My KICKR doesn't show up" }],
      "",
      { onStatus: (s) => statuses.push(s) },
    );
    registerAppTools(null);
    expect(offered[0]).toContain("check_app");
    expect(ran).toEqual(["check_app"]);
    expect(statuses).toContain("Checking the app");
    expect(reply.proposals[0].change).toEqual({ kind: "app", setting: { setting: "power_source", value: "trainer" } });
  });

  it("shows what a web search looks for and keeps its sources for the reply", async () => {
    const { registerAppTools } = await import("./app-tools");
    registerAppTools({
      tools: [{ type: "function", function: { name: "search_web", description: "", parameters: { type: "object", properties: {} } } }],
      status: { search_web: "Searching the web" },
      describe: (name, args) => (name === "search_web" ? `Searching the web for "${args.query}"` : undefined),
      apply: async () => "Done.",
      run: async (_name, args) => ({
        content: "{}",
        sources: args.query === "a" ? [{ url: "https://dcrainmaker.com/x", title: "DCR" }] : [{ url: "https://dcrainmaker.com/x", title: "DCR" }, { url: "https://bikeradar.com/y", title: "BR" }],
      }),
    });
    const replies = [call("search_web", { query: "a" }, "1"), call("search_web", { query: "b" }, "2"), say("The pedals.")];
    const statuses: string[] = [];
    const reply = await coachChat(async () => replies.shift()!, data, [{ role: "user", content: "Best power meter?" }], "", { onStatus: (s) => statuses.push(s) });
    registerAppTools(null);
    expect(statuses).toContain('Searching the web for "a"');
    expect(reply.sources?.map((s) => s.url)).toEqual(["https://dcrainmaker.com/x", "https://bikeradar.com/y"]);
  });
});

describe("feedback offers", () => {
  const offered = (tools: unknown[]) => (tools as { function: { name: string } }[]).some((t) => t.function.name === "suggest_feedback");

  it("offers feedback about the app once, with the summary for the form", async () => {
    let seen: unknown[] = [];
    const replies = [call("suggest_feedback", { kind: "problem", summary: "  I couldn't find where to change my FTP.  " }), say("It's in Settings → Profile. There's a Send feedback button below.")];
    const reply = await coachChat(
      async (_m, tools) => ((seen = tools), replies.shift()!),
      data,
      [{ role: "user", content: "Where's FTP? This app hides everything." }],
    );
    expect(offered(seen)).toBe(true);
    expect(reply.feedback).toEqual({ kind: "problem", summary: "I couldn't find where to change my FTP." });
  });

  it("doesn't offer it again once a reply in the conversation has", async () => {
    let seen: unknown[] = [];
    await coachChat(
      async (_m, tools) => ((seen = tools), say("Units are in Settings → Appearance.")),
      data,
      [
        { role: "user", content: "Can't find FTP." },
        { role: "assistant", content: "Settings → Profile.", meta: { feedback: { kind: "problem", summary: "FTP is hard to find." } } },
        { role: "user", content: "Units too, ugh." },
      ],
    );
    expect(offered(seen)).toBe(false);
  });

  it("checks the kind and summary", () => {
    expect(runTool(data, "suggest_feedback", { kind: "bug", summary: "x" }).content).toMatch(/^Error: kind/);
    expect(runTool(data, "suggest_feedback", { kind: "idea", summary: " " }).content).toMatch(/^Error: Give/);
    expect(runTool(data, "suggest_feedback", { kind: "idea", summary: "Group rides with friends" }).feedback).toEqual({ kind: "idea", summary: "Group rides with friends" });
  });

  it("isn't part of the morning brief", async () => {
    let seen: unknown[] = [];
    await morningBrief(async (_m, tools) => ((seen = tools), say("A good day for it.")), data, []);
    expect(offered(seen)).toBe(false);
  });
});

describe("what the athlete trains", () => {
  const off = { cycling: true, running: false, strength: false, core: true, flexibility: false };
  it("tells the coach Lactic plans riding plus what's switched on, and keeps the rest out", () => {
    const t = String(status({ ...data, sports: off }).trains);
    expect(t).toMatch(/plans cycling/);
    expect(t).toMatch(/core/);
    expect(t).toMatch(/not strength or flexibility/);
    expect(t).toMatch(/doesn't plan runs/);
    expect(runTool({ ...data, sports: off }, "propose_extra", { date: "2026-10-31", session: "strength", minutes: 40, reason: "x" }).content).toMatch(/^Error: Strength is off/);
    expect(runTool({ ...data, sports: off }, "propose_extra", { date: "2026-10-31", session: "run", minutes: 40, reason: "x" }).content).toMatch(/^Error: Lactic doesn't plan runs/);
  });
});
