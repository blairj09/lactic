// Keeps the coach's map of the app (app-guide.ts) from falling behind the app: a new Settings section,
// block or experiment fails here until the guide names it, and every "Settings → …" path the coach is
// given must still lead somewhere.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_GUIDE } from "./app-guide";
import { EXPERIMENTS } from "../experiments";
import { SECTIONS } from "~/settings/sections";
import { GUIDE } from "~/support/guide";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Files whose Section titles are Settings blocks. */
const SETTINGS_FILES = ["../../../src/settings/page.tsx", "../../../src/settings/strava-panel.tsx", "../../../src/settings/garmin-panel.tsx", "../../app/ride/route-bike.tsx"];
/** Blocks only development or Preview builds show; riders never see them. */
const DEV_ONLY = new Set(["Simulated gear", "Sandbox check"]);

const blockTitles = () =>
  SETTINGS_FILES.flatMap((f) => [...read(f).matchAll(/title="([^"]+)"/g)].map((m) => m[1])).filter((t) => !DEV_ONLY.has(t));

/** Text the coach is handed that may name Settings paths. */
const COACH_TEXT = () => [APP_GUIDE, ...Object.values(GUIDE).flat(), read("./chat.ts"), read("./tools.ts"), read("../../../src/support/tools.ts"), read("../../../src/support/definitions.ts")];

const lower = APP_GUIDE.toLowerCase();

describe("APP_GUIDE", () => {
  it("names every Settings section", () => {
    for (const s of SECTIONS) expect(APP_GUIDE, s.label).toContain(s.label);
  });

  it("names every Settings block a rider can see", () => {
    const titles = blockTitles();
    expect(titles.length).toBeGreaterThan(15);
    for (const t of titles) expect(lower, `Settings block "${t}" is missing from app-guide.ts`).toContain(t.toLowerCase());
  });

  it("names every experiment", () => {
    for (const e of EXPERIMENTS) expect(APP_GUIDE).toContain(e.title);
  });

  it("only sends riders to Settings sections that exist", () => {
    // Lactic's own Settings, not the computer's System Settings or another service's. Top level is a section; on a phone, Your computer and Notifications are reached by those names too.
    const tops = [...SECTIONS.map((s) => s.label), "Your computer", "Notifications"];
    for (const text of COACH_TEXT()) {
      for (const m of text.matchAll(/(?<!System |→ )Settings → ([^.,;:)"`]+)/g)) {
        const path = m[1];
        expect(
          tops.some((t) => path.startsWith(t)),
          `"Settings → ${path}" doesn't start with a Settings section (${tops.join(", ")})`,
        ).toBe(true);
      }
    }
  });

  it("knows the phone and Watch apps and how to pair a phone", () => {
    expect(APP_GUIDE).toContain("Pair a phone");
    expect(APP_GUIDE).toContain("Pair with your computer");
    expect(APP_GUIDE).toMatch(/Apple Watch/);
    expect(APP_GUIDE).toMatch(/Android/);
  });

  it("doesn't let the coach claim Lactic lacks something it simply doesn't know", () => {
    expect(APP_GUIDE).toMatch(/never say Lactic can't do something/);
  });
});
