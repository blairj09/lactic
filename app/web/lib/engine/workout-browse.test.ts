import { describe, expect, it } from "vitest";
import { STARTING_LEVELS } from "./library";
import { LIBRARY_CATEGORIES, WORKOUT_LIBRARY, libraryKey } from "./workout-library";
import { NO_FILTERS, browse, lengthOf, levelBand, type BrowseItem } from "./workout-browse";

const items: BrowseItem[] = WORKOUT_LIBRARY.map((w, i) => ({ key: libraryKey(w.id), workout: w, source: "library", favorite: i < 3 }));
const run = (f = NO_FILTERS, sort: "plan" | "shortest" | "hardest" = "plan", slots = [] as Parameters<typeof browse>[3]) => browse(items, f, STARTING_LEVELS, slots, sort, LIBRARY_CATEGORIES);

describe("browsing workouts", () => {
  it("shows everything with no filters and counts every choice", () => {
    const b = run();
    expect(b.items).toHaveLength(WORKOUT_LIBRARY.length);
    expect(b.counts.types.sweetSpot).toBe(25);
    expect(b.counts.sources.favorites).toBe(3);
    expect(Object.values(b.counts.lengths).reduce((a, n) => a + n, 0)).toBe(WORKOUT_LIBRARY.length);
  });

  it("ORs choices in one filter and ANDs filters, counting each against the others", () => {
    const b = run({ ...NO_FILTERS, types: ["sweetSpot", "threshold"], lengths: ["medium"] });
    expect(b.items.length).toBeGreaterThan(0);
    expect(b.items.every((i) => ["sweetSpot", "threshold"].includes(i.workout.category) && lengthOf(i.workout.duration) === "medium")).toBe(true);
    // Type counts ignore the type filter itself, so other types still say how many they'd show.
    expect(b.counts.types.vo2max).toBe(WORKOUT_LIBRARY.filter((w) => w.category === "vo2max" && lengthOf(w.duration) === "medium").length);
    expect(b.counts.types.sweetSpot + b.counts.types.threshold).toBe(b.items.length);
  });

  it("bands levels against yours and leaves recovery and tests out of level filters", () => {
    const tempo = WORKOUT_LIBRARY.find((w) => w.category === "tempo")!;
    expect(levelBand({ ...tempo, level: STARTING_LEVELS.tempo }, STARTING_LEVELS)).toBe("around");
    expect(levelBand({ ...tempo, level: STARTING_LEVELS.tempo + 3 }, STARTING_LEVELS)).toBe("harder");
    expect(levelBand(WORKOUT_LIBRARY.find((w) => w.category === "recovery")!, STARTING_LEVELS)).toBeNull();
    const b = run({ ...NO_FILTERS, levels: ["around"] });
    expect(b.items.some((i) => i.workout.category === "recovery" || i.workout.category === "tests")).toBe(false);
  });

  it("puts workouts that fit a coming day first, tagged with the day", () => {
    const fit = WORKOUT_LIBRARY.find((w) => w.category === "sweetSpot")!;
    const slot = { date: "2026-12-31", label: "Thu", zone: fit.zone, level: fit.level, duration: fit.duration };
    const b = run(NO_FILTERS, "plan", [slot]);
    expect(b.items[0].fits?.label).toBe("Thu");
    expect(b.items.find((i) => i.key === libraryKey(fit.id))?.fits?.date).toBe("2026-12-31");
  });

  it("searches names and sorts", () => {
    expect(run({ ...NO_FILTERS, query: "LADDER" }).items.every((i) => i.workout.workout.name.toLowerCase().includes("ladder"))).toBe(true);
    const short = run(NO_FILTERS, "shortest").items;
    expect(short[0].workout.duration).toBeLessThanOrEqual(short[short.length - 1].workout.duration);
  });
});

describe("run types", () => {
  it("sorts every run into a type", async () => {
    const { RUN_LIBRARY } = await import("./run-workouts");
    const { runType } = await import("./workout-browse");
    expect(RUN_LIBRARY.map((r) => runType(r.id))).toContain("threshold");
    expect(runType("long-90")).toBe("long");
    expect(runType("hills-40")).toBe("speed");
  });
});
