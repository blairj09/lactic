import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const saved = new Map<string, unknown>();
vi.mock("~/settings/store", () => ({
  getSetting: async (key: string, fallback: unknown) => (saved.has(key) ? saved.get(key) : fallback),
  setSetting: async (key: string, value: unknown) => void saved.set(key, value),
}));
vi.mock("~/platform/secrets", () => ({ secretStatus: async () => "…abcd" }));

import { setOs } from "~/platform/native";
import { complete, openRouterLook } from "./client";
import { company, requireSharing, sharing, sharingFor } from "./sharing";
import { DEFAULT_SETUP, type CoachSetup } from "./settings";
import { searchWeb } from "./web-search";

const cloud: CoachSetup = { ...DEFAULT_SETUP, mode: "builtin", monthlyCapUsd: null, webSearch: true, provider: { kind: "openrouter", baseUrl: "https://openrouter.ai/api/v1", hasKey: true }, chat: { model: "m" } };
const on = (kind: "anthropic" | "ollama" | "custom", baseUrl = ""): Pick<CoachSetup, "provider"> => ({ provider: { kind, baseUrl, hasKey: false } });

describe("sharing with an AI company", () => {
  beforeEach(() => {
    saved.clear();
    saved.set("coach.setup", cloud);
  });
  afterEach(() => {
    setOs("macos");
    vi.unstubAllGlobals();
  });

  it("names who gets the training, and nobody for a model on the computer", () => {
    expect(company(cloud)?.name).toBe("OpenRouter");
    expect(company(on("anthropic"))?.name).toBe("Anthropic");
    expect(company(on("ollama"))).toBeNull();
    expect(company(on("custom", "https://api.groq.com/openai/v1"))).toEqual({ id: "custom:api.groq.com", name: "api.groq.com" });
  });

  it("asks again when the company changes", () => {
    const yes = { company: "openrouter", allowed: true };
    expect(sharingFor(cloud, yes)).toBe("allowed");
    expect(sharingFor(on("anthropic"), yes)).toBe("unasked");
    expect(sharingFor(cloud, { company: "openrouter", allowed: false })).toBe("declined");
    expect(sharingFor(cloud, null)).toBe("unasked");
  });

  it("only asks on a phone", async () => {
    setOs("macos");
    expect(await sharing(cloud)).toBe("allowed");
    for (const phone of ["ios", "android"]) {
      setOs(phone);
      expect(await sharing(cloud)).toBe("unasked");
    }
  });

  it("sends nothing from a phone until the rider says yes", async () => {
    setOs("ios");
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    for (const answer of [undefined, { company: "openrouter", allowed: false }]) {
      if (answer) saved.set("phone.ai.sharing", answer);
      await expect(complete()([{ role: "user", content: "hi" }], [])).rejects.toThrow(/allow sharing with OpenRouter/);
      await expect(openRouterLook("", "", "s", [])).rejects.toThrow(/allow sharing/);
      await expect(searchWeb("bike tires")).rejects.toThrow(/allow sharing/);
    }
    expect(fetched).not.toHaveBeenCalled();
    saved.set("phone.ai.sharing", { company: "openrouter", allowed: true });
    await expect(requireSharing(cloud)).resolves.toBeUndefined();
  });
});
