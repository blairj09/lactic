import { describe, expect, it } from "vitest";
import { virtualRoadChoice } from "./virtual-choice";

describe("virtual road selection", () => {
  it("keeps the selected workout when choosing a route", () => {
    expect(virtualRoadChoice("course", "planned", "lactic")).toEqual({ source: "planned", trainer: "lactic" });
    expect(virtualRoadChoice("course", "library", "lactic")).toEqual({ source: "library", trainer: "lactic" });
  });
  it("uses Lactic control for a route free ride", () => {
    expect(virtualRoadChoice("course", "free", "app")).toEqual({ source: "free", trainer: "lactic" });
  });
  it("keeps the current ride and trainer for flat distance or off", () => {
    expect(virtualRoadChoice("flat", "planned", "lactic")).toEqual({ source: "planned", trainer: "lactic" });
    expect(virtualRoadChoice("flat", "free", "app")).toEqual({ source: "free", trainer: "app" });
  });
});

it("uses route resistance only for a free ride controlled by Lactic", async () => {
  const { routeControlsTrainer } = await import("./virtual-choice");
  expect(routeControlsTrainer("course", "planned", "lactic", 75)).toBe(false);
  expect(routeControlsTrainer("course", "free", "lactic", 75)).toBe(true);
  expect(routeControlsTrainer("course", "free", "app", 75)).toBe(false);
  expect(routeControlsTrainer("course", "free", "lactic", null)).toBe(false);
});
