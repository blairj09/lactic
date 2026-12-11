import { describe, expect, it } from "vitest";
import { steady, type Workout } from "../engine/workout";
import { cleanTitle, MAX_TITLE, rideFacts, titleMessages, type TitledRide } from "./coach-title";

const workout: Workout = { name: "Sweet Spot 3×12", segments: [steady(720, 0.9), steady(300, 0.5), steady(720, 0.9)] };
const ride: TitledRide = {
  name: "Sweet Spot 3×12",
  startedAt: "2026-12-09T14:10:00.000Z",
  durationSeconds: 3900,
  averagePower: 212.4,
  normalizedPower: 231.7,
  trainingStress: 71.26,
  intensityFactor: 0.8456,
  averageHr: 148.3,
  workout,
  intervals: null,
};

describe("coach-written Strava titles", () => {
  it("gives the coach the ride's stored numbers, rounded", () => {
    const facts = rideFacts(ride);
    expect(facts).toContain("Workout: Sweet Spot 3×12");
    expect(facts).toContain("Length: 65 min");
    expect(facts).toContain("Normalized power: 232 W");
    expect(facts).toContain("Intensity factor: 0.85");
    expect(facts).toContain("Average heart rate: 148 bpm");
  });

  it("leaves out what wasn't recorded", () => {
    const facts = rideFacts({ ...ride, averageHr: null, normalizedPower: null, workout: null, name: null });
    expect(facts).not.toContain("heart rate");
    expect(facts).toContain("Workout: Free ride");
  });

  it("puts the rider's prompt in the instructions", () => {
    const [system, user] = titleMessages(ride, "own", "  Mention the snow.  ");
    expect(system.content).toContain("Mention the snow.");
    expect(system.content).not.toContain("pun");
    expect(user.content).toContain("Sweet Spot");
    expect(titleMessages(ride, "epic", "")[0].content).not.toContain("instructions for titles");
  });

  it("adds a ready-made style, with the rider's words on top", () => {
    const system = titleMessages(ride, "punny", "No emoji.")[0].content;
    expect(system).toContain("pun");
    expect(system).toContain("No emoji.");
  });

  it("cleans the coach's answer into one title", () => {
    expect(cleanTitle('"Sweet Spot, Sour Legs"')).toBe("Sweet Spot, Sour Legs");
    expect(cleanTitle("Title: **Legs of Fire**\nBecause it was hard.")).toBe("Legs of Fire");
    expect(cleanTitle("<think>hmm</think>\n\n  Wednesday Watts  ")).toBe("Wednesday Watts");
    expect(cleanTitle("**\nHere's a title:\n\n# Spin Doctor")).toBe("Spin Doctor");
    expect(cleanTitle("<think>still thinking")).toBeNull();
    expect(cleanTitle("   ")).toBeNull();
    expect(cleanTitle(null)).toBeNull();
    const long = cleanTitle("x".repeat(200))!;
    expect([...long].length).toBe(MAX_TITLE);
    expect(long.endsWith("…")).toBe(true);
  });
});
