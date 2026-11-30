import { describe, expect, it } from "vitest";
import { canStartRide, startNeeds } from "./start";

const workout = { appTrainer: false, erg: false, ftpTest: false };

describe("canStartRide", () => {
  it("starts a planned workout on the trainer or on a power meter alone", () => {
    expect(canStartRide(workout, { trainer: "KICKR" })).toBe(true);
    expect(canStartRide(workout, { powerMeter: "Assioma" })).toBe(true);
    expect(canStartRide(workout, {})).toBe(false);
  });

  it("keeps FTP tests and Lactic's free ERG on the trainer", () => {
    expect(canStartRide({ ...workout, ftpTest: true }, { powerMeter: "Assioma" })).toBe(false);
    expect(canStartRide({ ...workout, ftpTest: true }, { trainer: "KICKR" })).toBe(true);
    expect(canStartRide({ ...workout, erg: true }, { powerMeter: "Assioma" })).toBe(false);
  });

  it("starts a free ride on the power meter while another app has the trainer", () => {
    expect(canStartRide({ ...workout, appTrainer: true }, { powerMeter: "Assioma" })).toBe(true);
  });
});

describe("startNeeds", () => {
  it("names what to connect", () => {
    expect(startNeeds(workout)).toBe("Connect a trainer or power meter first");
    expect(startNeeds({ ...workout, ftpTest: true })).toBe("Connect the trainer first");
    expect(startNeeds({ ...workout, appTrainer: true })).toBe("Connect a sensor first");
  });
});
