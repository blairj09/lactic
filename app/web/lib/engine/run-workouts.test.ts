import { describe, expect, it } from "vitest";
import { mainStep, readRun, RUN_LIBRARY, runById, runSeconds, runSteps, runStress, runTargetLabel, stepZone, timeInTarget, watchRun } from "./run-workouts";

const easy = runById("easy-40")!;

describe("the run library", () => {
  it("has unique ids and reads back as itself", () => {
    expect(new Set(RUN_LIBRARY.map((r) => r.id)).size).toBe(RUN_LIBRARY.length);
    for (const r of RUN_LIBRARY) expect(readRun(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it("runs about as long as each id says", () => {
    for (const r of RUN_LIBRARY) expect(Math.abs(runSeconds(r) / 60 - Number(r.id.split("-").at(-1)))).toBeLessThanOrEqual(1);
  });

  it("gives targets only to steps long enough for heart rate to follow", () => {
    for (const s of RUN_LIBRARY.flatMap(runSteps)) if (s.target) expect(s.seconds).toBeGreaterThanOrEqual(300);
  });
});

describe("runStress", () => {
  it("is hours × average share of threshold squared × 100", () => {
    const run = { id: "", name: "x", about: "", blocks: [{ repeat: 1, steps: [{ kind: "work" as const, seconds: 3600, target: null, effort: 0.8 }] }] };
    expect(runStress(run)).toBe(64);
  });
  it("ranks a hard run over an easy one of the same length", () => {
    expect(runStress(runById("tempo-40")!)).toBeGreaterThan(runStress(easy));
  });
});

describe("targets", () => {
  it("come from the running threshold", () => {
    expect(runTargetLabel(easy, 170)).toBe("HR 122–141");
    expect(runTargetLabel(easy, null)).toBe("72–83% of threshold HR");
    expect(runTargetLabel(runById("hills-40")!, 170)).toBe("by feel");
    expect(stepZone(mainStep(easy)!)).toBe(2);
    expect(stepZone(mainStep(runById("threshold-45")!)!)).toBe(4);
  });
});

describe("readRun", () => {
  it("turns away what isn't a run", () => {
    expect(readRun(null)).toBeNull();
    expect(readRun({ name: "x", blocks: [] })).toBeNull();
    expect(readRun({ ...easy, blocks: [{ repeat: 0, steps: easy.blocks[0].steps }] })).toBeNull();
    expect(readRun({ ...easy, blocks: [{ repeat: 1, steps: [{ kind: "work", seconds: 600, effort: 0.8, target: { low: 0.9, high: 0.8 } }] }] })).toBeNull();
    expect(readRun({ ...easy, blocks: [{ repeat: 50, steps: [{ kind: "work", seconds: 3600, effort: 0.8 }] }] })).toBeNull();
  });
});

describe("timeInTarget", () => {
  // 40 minutes at one reading every 5 s; the target runs from minute 5 to 35.
  const beats = (at: (minute: number) => number) => Array.from({ length: 480 }, (_, i) => at((i * 5) / 60));
  it("counts only targeted steps, after heart rate settles", () => {
    expect(timeInTarget(easy, beats((m) => (m < 6 || m >= 35 ? 90 : 130)), 5, 170)).toBe(1);
    expect(timeInTarget(easy, beats((m) => (m < 20.5 ? 130 : 160)), 5, 170)).toBeCloseTo(0.5, 2);
  });
  it("has nothing to say without readings or targets", () => {
    expect(timeInTarget(easy, beats(() => 0), 5, 170)).toBeNull();
    expect(timeInTarget(runById("hills-40")!, beats(() => 150), 5, 170)).toBeNull();
  });
});

describe("watchRun", () => {
  it("splits off the warm-up and cool-down and puts targets in bpm", () => {
    const w = watchRun("a", "2026-12-23", runById("threshold-45")!, 170);
    expect(w.warmup).toEqual({ seconds: 720, name: "Start slow" });
    expect(w.blocks).toEqual([{ repeat: 4, steps: [{ seconds: 300, low: 162, high: 173, rest: false }, { seconds: 90, name: "Easy jog", rest: true }] }]);
    expect(w.cooldown).toEqual({ seconds: 420, name: "Ease off" });
  });
  it("keeps a single-step run as its block", () => {
    const w = watchRun("a", "2026-12-23", runById("recovery-20")!, null);
    expect([w.warmup, w.cooldown, w.blocks.length]).toEqual([null, null, 1]);
  });
});
