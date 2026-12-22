import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MUSCLES } from "./engine/lifts";
import { BACK, FRONT, SILHOUETTE } from "./muscle-figure";

const swift = readFileSync(new URL("../../src-tauri/ios/watch/MuscleFigure.swift", import.meta.url), "utf8");

describe("muscle figure", () => {
  it("draws every muscle group on the front or the back", () => {
    for (const m of MUSCLES) expect((FRONT[m]?.length ?? 0) + (BACK[m]?.length ?? 0), m).toBeGreaterThan(0);
  });

  it("uses only absolute M, L, C and Z, which the Watch's path reader understands", () => {
    for (const d of [...SILHOUETTE, ...Object.values(FRONT).flat(), ...Object.values(BACK).flat()]) expect(d).toMatch(/^M[\d., MLCZ-]+$/);
  });

  it("matches the Watch's copy", () => {
    for (const d of SILHOUETTE) expect(swift).toContain(`"${d}"`);
    for (const side of [FRONT, BACK]) for (const [m, paths] of Object.entries(side)) for (const d of paths!) expect(swift, m).toContain(`"${d}"`);
  });
});
