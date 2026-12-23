import { describe, expect, it } from "vitest";
import { EXERCISES } from "./lifts";
import { HYROX_STATIONS, clock, goalSplits, loadLevels, parseHyroxTime, stationLine } from "./hyrox";

const station = (id: string) => HYROX_STATIONS.find((s) => s.id === id)!;

describe("hyrox", () => {
  it("lists the eight stations in race order, each a lift the logger knows", () => {
    expect(HYROX_STATIONS.map((s) => s.name)).toEqual(["SkiErg", "Sled push", "Sled pull", "Burpee broad jumps", "Row", "Farmer's carry", "Sandbag lunges", "Wall balls"]);
    const names = new Set(EXERCISES.map((e) => e.name));
    for (const s of HYROX_STATIONS) expect(names.has(s.lift)).toBe(true);
    expect(HYROX_STATIONS.reduce((a, s) => a + s.share, 0)).toBeCloseTo(1, 5);
  });

  it("carries the weights of the division and category", () => {
    expect(stationLine(station("push"), "open", "men")).toBe("50 m · 152 kg");
    expect(stationLine(station("push"), "open", "women")).toBe("50 m · 102 kg");
    expect(stationLine(station("push"), "pro", "women")).toBe("50 m · 152 kg");
    expect(stationLine(station("push"), "pro", "men")).toBe("50 m · 202 kg");
    expect(stationLine(station("wallballs"), "pro", "men")).toBe("100 × 9 kg");
    expect(stationLine(station("ski"), "pro", "men")).toBe("1000 m");
    // Mixed doubles carry the men's Open weights; a mixed relay, each their own.
    expect(loadLevels("doubles", "mixed")).toEqual([1]);
    expect(stationLine(station("farmers"), "relay", "mixed")).toBe("200 m · 2 × 16 / 2 × 24 kg");
    expect(stationLine(station("lunges"), "relay", "mixed")).toBe("100 m · 10 / 20 kg");
  });

  it("splits a goal time into run pace, stations and Roxzone", () => {
    const s = goalSplits(85 * 60);
    expect(s.runSeconds).toBe(319);
    expect(s.stationSeconds).toBe(2040);
    expect(s.runSeconds * 8 + s.stationSeconds + s.roxzoneSeconds).toBe(85 * 60);
    expect(s.stations).toHaveLength(8);
  });

  it("reads and writes finish times", () => {
    expect(parseHyroxTime("1:25:00")).toBe(5100);
    expect(parseHyroxTime("1:25")).toBe(5100);
    expect(parseHyroxTime("85:30")).toBe(5130);
    expect(parseHyroxTime("0:10:00")).toBeNull();
    expect(parseHyroxTime("1:75:00")).toBeNull();
    expect(parseHyroxTime("fast")).toBeNull();
    expect(clock(5100)).toBe("1:25:00");
    expect(clock(298)).toBe("4:58");
  });
});
