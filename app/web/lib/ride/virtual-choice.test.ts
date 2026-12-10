import { describe, expect, it } from "vitest";
import { virtualRoadChoice } from "./virtual-choice";

describe("virtual road selection", () => {
  it("switches a workout or another trainer app to a Lactic free ride when choosing a route", () => {
    expect(virtualRoadChoice("course", "planned", "lactic")).toEqual({ source: "free", trainer: "lactic" });
    expect(virtualRoadChoice("course", "free", "app")).toEqual({ source: "free", trainer: "lactic" });
  });
  it("keeps the current ride and trainer for flat distance or off", () => {
    expect(virtualRoadChoice("flat", "planned", "lactic")).toEqual({ source: "planned", trainer: "lactic" });
    expect(virtualRoadChoice("off", "free", "app")).toEqual({ source: "free", trainer: "app" });
  });
});
