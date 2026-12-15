import { describe, expect, it } from "vitest";
import { decodeFit, FIT_SPORT_CYCLING } from "./decode";
import { encodeRideFit, FIT_MANUFACTURER_DEVELOPMENT, fitCrc } from "./encode";
import { rideFromFit } from "./ride";
import { virtualDistance, virtualSpeeds } from "../engine/virtual-speed";
import { kcalFromWork } from "../engine/health-export";
import { GARMIN_MODELS } from "./garmin-devices";

const startedAt = new Date("2026-10-31T13:00:00Z");
const seconds = 600;
const ride = {
  startedAt,
  watts: Array.from({ length: seconds }, (_, i) => (i < 300 ? 150 : 250)),
  heartRate: Array.from({ length: seconds }, (_, i) => (i < 10 ? 0 : 140)),
  cadence: Array.from({ length: seconds }, () => 90),
};

// Inspect FIT messages independently of the ride decoder, which ignores device_info and file_creator.
function fitMessages(bytes: Uint8Array, target: number): Map<number, number>[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const definitions = new Map<number, { global: number; fields: [number, number][] }>();
  const messages: Map<number, number>[] = [];
  let offset = bytes[0];
  const end = offset + view.getUint32(4, true);
  while (offset < end) {
    const header = bytes[offset++], local = header & 15;
    if (header & 0x40) {
      const global = view.getUint16(offset + 2, true), count = bytes[offset + 4];
      offset += 5;
      const fields: [number, number][] = [];
      for (let i = 0; i < count; i++, offset += 3) fields.push([bytes[offset], bytes[offset + 1]]);
      definitions.set(local, { global, fields });
    } else {
      const definition = definitions.get(local)!;
      const values = new Map<number, number>();
      for (const [field, size] of definition.fields) {
        if (size === 1) values.set(field, view.getUint8(offset));
        if (size === 2) values.set(field, view.getUint16(offset, true));
        if (size === 4) values.set(field, view.getUint32(offset, true));
        offset += size;
      }
      if (definition.global === target) messages.push(values);
    }
  }
  return messages;
}

describe("FIT encoding", () => {
  it("uses the FIT checksum", () => {
    expect(fitCrc([..."123456789"].map((c) => c.charCodeAt(0)))).toBe(0xbb3d);
  });

  it("names Lactic as the product", () => {
    const bytes = encodeRideFit(ride);
    const text = String.fromCharCode(...bytes.subarray(0, 80));
    expect(text).toContain("Lactic\u0000");
  });

  it("writes Garmin identity while preserving the ride and valid checksums", () => {
    const normal = decodeFit(encodeRideFit(ride));
    const bytes = encodeRideFit(ride, { product: 3122, unitId: 1234567890 });
    const emulated = decodeFit(bytes);
    expect(emulated).toMatchObject({ manufacturer: 1, product: 3122, serialNumber: 1234567890 });
    expect(emulated.records).toEqual(normal.records);
    expect(emulated.laps).toEqual(normal.laps);
    expect(fitCrc(bytes.subarray(0, 14))).toBe(0);
    expect(fitCrc(bytes)).toBe(0);
    expect(String.fromCharCode(...bytes.subarray(0, 100))).not.toContain("Lactic\u0000");
  });

  it("leaves the unit ID absent when it is not provided", () => {
    const bytes = encodeRideFit(ride, { product: 3121 });
    expect(decodeFit(bytes).serialNumber).toBeUndefined();
    expect(fitMessages(bytes, 23)[0].get(3)).toBe(0); // FIT uint32z invalid
  });

  it("adds Garmin creator metadata matching file identity and model firmware", () => {
    const bytes = encodeRideFit(ride, { product: 3843, unitId: 1234567890 });
    const [device] = fitMessages(bytes, 23);
    expect(Object.fromEntries(device)).toMatchObject({ 0: 0, 2: 1, 3: 1234567890, 4: 3843, 5: 2922, 25: 5 });
    expect(device.get(253)).toBe(Math.round(startedAt.getTime() / 1000) - 631065600);
    expect(Object.fromEntries(fitMessages(bytes, 49)[0])).toMatchObject({ 0: 2922 });
    expect(fitMessages(encodeRideFit(ride), 23)).toHaveLength(0);
    expect(fitMessages(encodeRideFit(ride), 49)).toHaveLength(0);
  });

  it("keeps virtual speed and distance records intact with Garmin identity", () => {
    const virtual = { ...ride, speeds: virtualSpeeds(ride.watts, 75) };
    const bytes = encodeRideFit(virtual, { product: 3843, unitId: 1234567890 });
    expect(fitCrc(bytes)).toBe(0);
    const emulated = decodeFit(bytes);
    expect(emulated.records).toEqual(decodeFit(encodeRideFit(virtual)).records);
    expect(emulated.records[599].distance).toBeCloseTo(virtualDistance(virtual.speeds), 0);
  });

  it("keeps virtual route records intact with Garmin identity", () => {
    const route = { ...ride, speeds: virtualSpeeds(ride.watts, 75), altitudes: ride.watts.map((_, i) => 100 + i / 10), route: [[40, -105, 0], [40.001, -105.001, 300]] as [number, number, number][] };
    const bytes = encodeRideFit(route, { product: 3843, unitId: 1234567890 });
    expect(fitCrc(bytes)).toBe(0);
    expect(decodeFit(bytes).records).toEqual(decodeFit(encodeRideFit(route)).records);
  });

  it("includes known firmware for a supported watch", () => {
    const bytes = encodeRideFit(ride, { product: 3906 });
    expect(fitMessages(bytes, 23)[0].get(5)).toBe(2511);
    expect(fitMessages(bytes, 49)[0].get(0)).toBe(2511);
  });

  it("writes each catalog model's firmware consistently or leaves it unknown", () => {
    expect(new Set(GARMIN_MODELS.map((m) => m.product)).size).toBe(GARMIN_MODELS.length);
    for (const model of GARMIN_MODELS) {
      const bytes = encodeRideFit({ ...ride, watts: [150], heartRate: [140], cadence: [90] }, { product: model.product });
      expect(fitMessages(bytes, 23)[0].get(5)).toBe(model.software ?? 0xffff);
      const creator = fitMessages(bytes, 49);
      if (model.software === undefined) expect(creator).toHaveLength(0);
      else expect(creator[0].get(0)).toBe(model.software);
    }
  });

  it("rejects invalid Garmin product and unit IDs", () => {
    for (const unitId of [0, -1, 1.5, 4294967296, NaN]) {
      expect(() => encodeRideFit(ride, { product: 3122, unitId })).toThrow();
    }
    expect(() => encodeRideFit(ride, { product: 65535 })).toThrow();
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

  it("reads a virtual ride back as virtual, with its speed", () => {
    const fit = decodeFit(encodeRideFit({ startedAt, watts: [200, 220], heartRate: [], cadence: [], speeds: [8, 9] }));
    expect(fit.subSport).toBe(58);
    expect(fit.totalDistanceMeters).toBe(17);
    expect(fit.records.map((r) => [r.speed, r.distance])).toEqual([[8, 8], [9, 17]]);
    expect(fit.records.every((r) => r.lat === undefined && r.altitude === undefined)).toBe(true);
    const imported = rideFromFit(fit, "Virtual");
    expect(imported.virtualDistance).toBe(true);
    expect(imported.distanceMeters).toBe(17);
    expect(imported.stream.virtualSpeed).toEqual([8.5]);
  });

  it("writes virtual route positions and elevation without classifying the ride as outdoor", () => {
    const fit = decodeFit(encodeRideFit({ startedAt, watts: [200, 200], heartRate: [], cadence: [], speeds: [8, 8], altitudes: [1500, 1501], route: [[40, -105, 0], [40.001, -105.001, 1]] }));
    expect(fit.subSport).toBe(58);
    expect(fit.records[1].lat).toBeCloseTo(40.001, 5);
    expect(fit.records[1]).toMatchObject({ distance: 16, speed: 8, altitude: 1501 });
    const imported = rideFromFit(fit, "Virtual");
    expect(imported.stream.route).toBeNull();
    expect(imported.stream.virtualRoute?.length).toBe(2);
    expect(imported.stream.virtualAltitude).toEqual([1501]);
    expect(fitCrc(encodeRideFit({ startedAt, watts: [200, 200], heartRate: [], cadence: [], speeds: [8, 8], altitudes: [1500, 1501], route: [[40, -105, 0]] }))).toBe(0);
  });

  it("writes elevation on generated terrain, and speed at course points without elevation", () => {
    const terrain = decodeFit(encodeRideFit({ startedAt, watts: [200, 200], heartRate: [], cadence: [], speeds: [8, 8], altitudes: [10, 12] }));
    expect(terrain.records.map((r) => [r.altitude, r.distance, r.lat])).toEqual([[10, 8, undefined], [12, 16, undefined]]);
    const course = decodeFit(encodeRideFit({ startedAt, watts: [200, 200], heartRate: [], cadence: [], speeds: [8, 8], route: [[40, -105, 1]] }));
    expect(course.records[1]).toMatchObject({ distance: 16, speed: 8, altitude: undefined });
    expect(course.records[1].lat).toBeCloseTo(40, 5);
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

  it("writes work, calories and the ride's power, heart rate and cadence on each lap and the session", () => {
    const fit = decodeFit(encodeRideFit({ ...ride, laps: [300, 450] }));
    expect(fit.laps.map((l) => l.totalWorkJoules)).toEqual([45_000, 37_500, 37_500]);
    expect(fit.laps.map((l) => l.totalCalories)).toEqual([45_000, 37_500, 37_500].map(kcalFromWork));
    expect(fit).toMatchObject({
      totalWorkJoules: 120_000,
      totalCalories: kcalFromWork(120_000),
      averagePower: 200,
      maxPower: 250,
      averageHeartRate: 140,
      maxHeartRate: 140,
      averageCadence: 90,
    });
    expect(fit.totalCalories).toBe(120); // about a kcal per kJ

    const stored = decodeFit(encodeRideFit({ startedAt, stepSeconds: 5, watts: [100, 200], heartRate: [], cadence: [] }));
    expect(stored.totalWorkJoules).toBe(1_500); // each sample counts for its 5 seconds
  });

  it("leaves work and calories out of a ride without power", () => {
    const fit = decodeFit(encodeRideFit({ ...ride, watts: [] }));
    expect(fit.totalWorkJoules).toBeUndefined();
    expect(fit.totalCalories).toBeUndefined();
    expect(fit.laps[0].totalCalories).toBeUndefined();
    expect(fit.averagePower).toBeUndefined();
    expect(fit.averageHeartRate).toBe(140);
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

  it("writes virtual speed and distance as a virtual ride", () => {
    const speeds = virtualSpeeds(ride.watts, 75);
    const fit = decodeFit(encodeRideFit({ ...ride, speeds, laps: [300] }));
    expect(fit.subSport).toBe(58);
    expect(fit.totalDistanceMeters).toBeCloseTo(virtualDistance(speeds), 0);
    expect(fit.records[599].distance).toBeCloseTo(virtualDistance(speeds), 0);
    expect(fit.records[599].speed).toBeCloseTo(speeds[599], 2);
    expect(rideFromFit(fit, "Sweet spot").distanceMeters).toBeCloseTo(virtualDistance(speeds), 0);
    expect(fitCrc(encodeRideFit({ ...ride, speeds }))).toBe(0);
  });

  it("leaves virtual speed out of rides with a GPS track", () => {
    const fit = decodeFit(
      encodeRideFit({ startedAt, indoor: false, watts: [200, 200], heartRate: [], cadence: [], speeds: [8, 8], route: [[45.5, -122.6, 0]] }),
    );
    expect(fit.subSport).toBe(7);
    expect(fit.totalDistanceMeters).toBeUndefined();
  });
});
