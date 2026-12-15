import { describe, expect, it } from "vitest";
import { syncNotice } from "./phone-sync";

const now = new Date("2026-12-15T23:06:00Z").getTime();

describe("syncNotice", () => {
  it("stays quiet while syncs work, or failed only briefly", () => {
    expect(syncNotice(null, now)).toBeNull();
    expect(syncNotice({ ok: now - 5 * 60_000, error: null, otherNetwork: false }, now)).toBeNull();
    expect(syncNotice({ ok: now - 20 * 60_000, error: "Can't reach", otherNetwork: false }, now)).toBeNull();
  });

  it("says since when, and names a different network", () => {
    const ok = now - 3 * 3600_000;
    expect(syncNotice({ ok, error: "x", otherNetwork: true }, now)).toMatch(/^Not synced since .+: different Wi-Fi from your computer\.$/);
    expect(syncNotice({ ok, error: "x", otherNetwork: false }, now)).toMatch(/^Not synced since .+\.$/);
    expect(syncNotice({ ok: null, error: "x", otherNetwork: false }, now)).toBe("Not synced with your computer yet.");
  });
});
