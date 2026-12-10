import { describe, expect, it } from "vitest";
import { decodeFit, FIT_SPORT_CYCLING } from "./decode";
import { encodeRideFit, FIT_MANUFACTURER_DEVELOPMENT, fitCrc } from "./encode";
import { rideFromFit } from "./ride";

const startedAt = new Date("2026-10-31T13:00:00Z");
const seconds = 600;
const ride = {
  startedAt,
  watts: Array.from({ length: seconds }, (_, i) => (i < 300 ? 150 : 250)),
  heartRate: Array.from({ length: seconds }, (_, i) => (i < 10 ? 0 : 140)),
  cadence: Array.from({ length: seconds }, () => 90),
};

describe("FIT encoding", () => {
  it("uses the FIT checksum", () => {
    expect(fitCrc([..."123456789"].map((c) => c.charCodeAt(0)))).toBe(0xbb3d);
  });

  it("names Lactic as the product", () => {
    const bytes = encodeRideFit(ride);
    const text = String.fromCharCode(...bytes.subarray(0, 80));
    expect(text).toContain("Lactic\u0000");
  });

  it("writes a file whose header and whole-file checksums hold", () => {
    const bytes = encodeRideFit(ride);
    expect(fitCrc(bytes.subarray(0, 14))).toBe(0);
    expect(fitCrc(bytes)).toBe(0);
  });

  it("reads back as the same indoor ride", () => {
    const fit = decodeFit(encodeRideFit(ride));
    expect(fit.manufacturer).toBe(FIT_MANUFACTURER_DEVELOPMENT);
    expect(fit.sport).toBe(FIT_SPORT_CYCLING);
    expect(fit.subSport).toBe(6);
    expect(fit.startTime).toEqual(startedAt);
    expect(fit.totalTimerSeconds).toBe(seconds);
    expect(fit.records).toHaveLength(seconds);
    expect(fit.records[0]).toMatchObject({ timestamp: startedAt, power: 150, cadence: 90, heartRate: undefined });
    expect(fit.records[599]).toMatchObject({ power: 250, heartRate: 140 });

    const imported = rideFromFit(fit, "Sweet spot");
    expect(imported.summary.durationSeconds).toBe(seconds);
    expect(imported.summary.averagePower).toBe(200);
  });

  it("writes a stored 5-second stream with its GPS track as an outdoor ride", () => {
    const fit = decodeFit(
      encodeRideFit({
        startedAt,
        stepSeconds: 5,
        indoor: false,
        watts: [200, 210, 220, 230],
        heartRate: [130, 131, 132, 133],
        cadence: [85, 86, 87, 88],
        route: [
          [45.5, -122.6, 0],
          [45.501, -122.601, 10],
        ],
      }),
    );
    expect(fit.subSport).toBe(7);
    expect(fit.totalTimerSeconds).toBe(20);
    expect(fit.records).toHaveLength(4);
    expect(fit.records[1].timestamp).toEqual(new Date(startedAt.getTime() + 5000));
    expect(fit.records[0].lat).toBeCloseTo(45.5, 5);
    expect(fit.records[0].lng).toBeCloseTo(-122.6, 5);
    expect(fit.records[1].lat).toBeUndefined();
    expect(fit.records[2].lat).toBeCloseTo(45.501, 5);
  });

  it("writes a lap per workout block, each with its own numbers", () => {
    const fit = decodeFit(encodeRideFit({ ...ride, laps: [300, 450] }));
    expect(fit.laps.map((l) => [l.startTime.getTime() - startedAt.getTime(), l.totalElapsedSeconds])).toEqual([
      [0, 300],
      [300_000, 150],
      [450_000, 150],
    ]);
    expect(fit.laps.map((l) => l.averagePower)).toEqual([150, 250, 250]);
    expect(fit.laps[0].averageHeartRate).toBe(140); // the seconds without a reading are left out
    expect(fit.totalTimerSeconds).toBe(seconds);
    expect(fitCrc(encodeRideFit({ ...ride, laps: [300, 450] }))).toBe(0);
  });

  it("keeps one lap without blocks, and drops lap starts outside the ride", () => {
    expect(decodeFit(encodeRideFit(ride)).laps).toHaveLength(1);
    expect(decodeFit(encodeRideFit({ ...ride, laps: [0, 600, 900] })).laps).toHaveLength(1);
    // A 5-second stream puts the boundary on the nearest sample.
    const stored = decodeFit(encodeRideFit({ startedAt, stepSeconds: 5, watts: [100, 100, 200, 200], heartRate: [], cadence: [], laps: [10] }));
    expect(stored.laps.map((l) => [l.totalElapsedSeconds, l.averagePower])).toEqual([
      [10, 100],
      [10, 200],
    ]);
  });
});

// Read fields directly, including invalid sentinels, independently of the activity decoder.
function summaries(bytes: Uint8Array, global: number): Map<number, number>[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const definitions = new Map<number, { global: number; fields: [number, number][] }>();
  const messages: Map<number, number>[] = [];
  let offset = bytes[0];
  const end = offset + view.getUint32(4, true);
  while (offset < end) {
    const header = bytes[offset++], local = header & 15;
    if (header & 0x40) {
      const message = view.getUint16(offset + 2, true), count = bytes[offset + 4];
      offset += 5;
      const fields: [number, number][] = [];
      for (let i = 0; i < count; i++, offset += 3) fields.push([bytes[offset], bytes[offset + 1]]);
      definitions.set(local, { global: message, fields });
    } else {
      const definition = definitions.get(local)!;
      const fields = new Map<number, number>();
      for (const [num, size] of definition.fields) {
        if (size === 1) fields.set(num, view.getUint8(offset));
        else if (size === 2) fields.set(num, view.getUint16(offset, true));
        else if (size === 4) fields.set(num, view.getUint32(offset, true));
        offset += size;
      }
      if (definition.global === global) messages.push(fields);
    }
  }
  return messages;
}

describe("FIT summary fields", () => {
  it("writes work, calories and sensor summaries for each lap and the whole session", () => {
    const bytes = encodeRideFit({ startedAt, stepSeconds: 5, watts: [100, 0, 200, 300], heartRate: [0, 120, 140, 160], cadence: [80, 0, 90, 100], laps: [10] });
    const laps = summaries(bytes, 19);
    expect(laps.map((m) => [m.get(48), m.get(11)])).toEqual([[500, 1], [2500, 3]]);
    const session = summaries(bytes, 18)[0];
    expect([session.get(48), session.get(11)]).toEqual([3000, 3]);
    expect([session.get(20), session.get(21), session.get(16), session.get(17), session.get(18)]).toEqual([150, 300, 140, 160, 68]);
  });

  it("ignores missing power samples rather than treating them as zero", () => {
    const bytes = encodeRideFit({ startedAt, watts: [100, null, 300], heartRate: [], cadence: [] });
    const session = summaries(bytes, 18)[0];
    expect([session.get(20), session.get(48)]).toEqual([200, 400]);
    expect(decodeFit(bytes).records[1].power).toBeUndefined();
  });

  it("marks work and calories invalid without power, but preserves a real zero", () => {
    const bytes = encodeRideFit({ startedAt, watts: [0], heartRate: [120, 130], cadence: [], laps: [1] });
    const laps = summaries(bytes, 19);
    expect([laps[0].get(48), laps[0].get(11)]).toEqual([0, 0]);
    expect([laps[1].get(48), laps[1].get(11)]).toEqual([0xffffffff, 0xffff]);
    const noPower = encodeRideFit({ startedAt, watts: [], heartRate: [120], cadence: [] });
    const session = summaries(noPower, 18)[0];
    expect([session.get(48), session.get(11)]).toEqual([0xffffffff, 0xffff]);
  });
});
