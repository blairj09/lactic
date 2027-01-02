// The API keys come across even when the row sync stops partway, and a failure is shown, not lost.
import { beforeEach, describe, expect, it, vi } from "vitest";

let syncReplies: (() => unknown)[] = [];
let keys: () => Promise<number> = async () => 1;
const calls: string[] = [];
vi.mock("./plugin", () => ({
  phoneStatus: async () => ({ paired: { computer: "Mac", deviceId: "d", lastSentAt: null } }),
  send: async (kind: string) => {
    calls.push(kind);
    const next = syncReplies.shift();
    if (!next) throw new Error("no reply");
    return next();
  },
}));
vi.mock("./keys", () => ({ syncKeys: () => keys() }));
vi.mock("~/platform/native", () => ({
  phoneWord: () => "iPhone",
  invoke: async (cmd: string) => (cmd === "sync_outgoing" ? { cursor: null, changes: [], upto: 0, more: false } : 5),
}));
const settings = new Map<string, unknown>();
vi.mock("~/settings/store", () => ({
  getSetting: async (k: string, d: unknown) => (settings.has(k) ? settings.get(k) : d),
  setSetting: async (k: string, v: unknown) => void settings.set(k, v),
}));
vi.mock("~/settings/shared-prefs", () => ({ applySharedPrefs: async () => {} }));
vi.mock("~/shims/next-cache", () => ({ revalidatePath: () => {} }));
vi.stubGlobal("window", { dispatchEvent: () => true });
vi.stubGlobal("CustomEvent", class {
  constructor(public type: string, public init?: unknown) {}
});

import { onLinkState, otherNetwork, syncWithComputer, type LinkState } from "./link";

let last: LinkState;
onLinkState((s) => (last = s));

beforeEach(() => {
  calls.length = 0;
  keys = async () => 1;
});

describe("syncWithComputer", () => {
  it("still syncs keys when a later round of rows fails", async () => {
    const more = () => ({ cursor: null, changes: [], more: true, applied: 0, rejected: [] });
    syncReplies = [more, () => { throw new Error("row failed"); }];
    let synced = false;
    keys = async () => ((synced = true), 1);
    await syncWithComputer();
    expect(synced).toBe(true);
    expect(last.error).toBe("row failed");
    expect(last.keysError).toBeNull();
  });

  it("says why the keys didn't come across", async () => {
    syncReplies = [() => ({ cursor: null, changes: [], more: false, applied: 0, rejected: [] })];
    keys = async () => {
      throw new Error("The keychain on the computer is locked");
    };
    await syncWithComputer();
    expect(last.error).toBeNull();
    expect(last.keysError).toBe("The keychain on the computer is locked");
  });

  it("doesn't try keys when the computer never answered", async () => {
    syncReplies = [];
    let tried = false;
    keys = async () => ((tried = true), 0);
    await syncWithComputer();
    expect(tried).toBe(false);
    expect(last.running).toBe(false);
  });

  it("lets go of a sync whose request never comes back", async () => {
    vi.useFakeTimers();
    try {
      syncReplies = [() => new Promise(() => {})];
      const first = syncWithComputer();
      await vi.advanceTimersByTimeAsync(181_000);
      await first;
      expect(last.running).toBe(false);
      expect(last.error).toBe("Your computer didn't answer in 180 s");
      // The next sync starts afresh rather than joining the stuck one.
      syncReplies = [() => ({ cursor: null, changes: [], more: false, applied: 0, rejected: [] })];
      await syncWithComputer();
      expect(last.error).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the last sync that worked apart from the last try", async () => {
    syncReplies = [() => ({ cursor: null, changes: [], more: false, applied: 0, rejected: [] })];
    await syncWithComputer();
    const ok = last.ok;
    expect(ok).not.toBeNull();
    expect(settings.get("sync.lastOk")).toBe(ok);
    syncReplies = [];
    await new Promise((r) => setTimeout(r, 5));
    await syncWithComputer();
    expect(last.error).toBe("no reply");
    expect(last.ok).toBe(ok);
    expect(last.at).not.toBe(ok);
  });
});

describe("otherNetwork", () => {
  it("reads the two addresses from the different-network error", () => {
    const e =
      "This iPhone and james-mbp (2) are on different networks: the iPhone is 192.168.1.14, the computer is james-mbp.local, 192.168.4.80. Join the iPhone to the same Wi-Fi as the computer (often two routers each make their own network), then try again.";
    expect(otherNetwork(e)).toEqual({ phone: "192.168.1.14", computer: "james-mbp.local, 192.168.4.80" });
    expect(otherNetwork(e.replaceAll("iPhone", "iPad"))?.phone).toBe("192.168.1.14");
    expect(otherNetwork("This phone and PC are on different networks: the phone is 10.0.0.2, the computer is 192.168.4.80. Join the phone…")).toEqual({ phone: "10.0.0.2", computer: "192.168.4.80" });
    expect(otherNetwork("Can't reach the Mac")).toBeNull();
    expect(otherNetwork(null)).toBeNull();
  });
});
