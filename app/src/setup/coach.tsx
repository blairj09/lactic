// Your coach: none, the built-in coach on an AI model you choose (a cloud key or a model on this
// computer), or an AI app you already use (Claude Desktop and others) connected over MCP.

import { useEffect, useState } from "react";
import { button, Field, input, Notice, Pill, Result } from "@/components/ui";
import Select from "@/components/select";
import { SwitchRow } from "@/components/switch";
import { answerSharing, askSharing, useSharing } from "~/ai/sharing";
import { formatMonthly, monthlyEstimate } from "~/ai/cost";
import { knownPrice, PROVIDERS, preset, type ProviderKind } from "~/ai/providers";
import { coachSetup, saveCoachSetup, SECRET_AI, webSearchSupported, type CoachMode, type CoachSetup, type ModelChoice } from "~/ai/settings";
import { listModels, testModel, type ModelInfo } from "~/ai/test";
import { invoke, isDesktop, isPhone, openExternal, phoneWord, thisDevice } from "~/platform/native";
import { deleteSecret, rebindSecret, saveSecret, secretStatus } from "~/platform/secrets";
import { cancelOpenRouterSignIn, canSignIn, signInWithOpenRouter } from "~/ai/openrouter-signin";

const MODES: { mode: CoachMode; title: string; line: string }[] = [
  {
    mode: "builtin",
    title: "Built-in coach",
    line: "Chat inside Lactic, on an AI model you pick.",
  },
  {
    mode: "external",
    title: "An AI app you already use",
    line: "Chat in Claude Desktop or another MCP app. It reads your training here.",
  },
  {
    mode: "none",
    title: "No coach",
    line: "Just the plan, workouts and your numbers.",
  },
];

/**
 * On the iPhone: no models on this device and no MCP server, so a cloud key or no coach. A choice
 * synced from the computer (an AI app, Ollama) keeps working there and is named here.
 */
const PHONE_MODES = new Set<CoachMode>(["builtin", "none"]);

export function useCoachSetup() {
  const [setup, setSetup] = useState<CoachSetup | null>(null);
  useEffect(() => {
    void coachSetup().then(setSetup);
  }, []);
  const update = async (next: CoachSetup) => {
    setSetup(next);
    await saveCoachSetup(next);
  };
  return [setup, update] as const;
}

/** A labelled block of controls (Field wraps a <label>, which buttons inside mustn't share). */
function Group({ label, hint, children }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <span className="block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-sm text-muted">{hint}</span>}
    </div>
  );
}

export function CoachSetupPanel() {
  const [setup, update] = useCoachSetup();
  if (!setup) return null;
  const modes = MODES.filter((m) => !isPhone() || PHONE_MODES.has(m.mode) || m.mode === setup.mode);
  const current = MODES.find((m) => m.mode === setup.mode);
  return (
    <div className="space-y-6">
      <Group label="Coach" hint={current?.line}>
        <Select className={`${input} w-full sm:w-80`} aria-label="Coach" value={setup.mode} onChange={(mode) => void update({ ...setup, mode: mode as CoachMode })}>
          {modes.map((m) => (
            <option key={m.mode} value={m.mode}>
              {m.title}
            </option>
          ))}
        </Select>
      </Group>
      {isPhone() && setup.mode === "external" && <Notice>Your coach is an AI app on your computer. Chat with it there; its suggestions show up here too.</Notice>}
      {setup.mode === "builtin" && <BuiltinSetup setup={setup} update={update} />}
      {setup.mode === "builtin" && !isPhone() && <AlongsideSetup on={Boolean(setup.alongside)} onChange={(alongside) => void update({ ...setup, alongside })} />}
      {setup.mode === "external" && !isPhone() && <ExternalSetup />}
    </div>
  );
}

// --- built-in -----------------------------------------------------------------------------------

function BuiltinSetup({ setup, update }: { setup: CoachSetup; update: (s: CoachSetup) => Promise<void> }) {
  const kind = setup.provider?.kind ?? null;
  const info = kind ? preset(kind) : null;
  const [keySaved, setKeySaved] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const load = () => void secretStatus(SECRET_AI).then(setKeySaved);
    load();
    // A key that arrives from the paired computer (or phone) while this is open.
    const onSettings = (e: Event) => {
      if ((e as CustomEvent<string>).detail === "secrets") load();
    };
    window.addEventListener("lactic:settings", onSettings);
    return () => window.removeEventListener("lactic:settings", onSettings);
  }, []);

  const ready = Boolean(info && (info.local || setup.provider?.hasKey || kind === "custom"));
  useEffect(() => {
    if (!ready) return setModels(null);
    setModelsError(null);
    listModels(setup)
      .then(setModels)
      .catch((e) => {
        setModels([]);
        setModelsError(e instanceof Error ? e.message : String(e));
      });
    // Refetch when the provider or key changes.
  }, [ready, kind, setup.provider?.baseUrl, setup.provider?.hasKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickProvider = (k: ProviderKind) => {
    const p = preset(k);
    void update({
      ...setup,
      provider: {
        kind: k,
        baseUrl: p.baseUrl,
        hasKey: Boolean(keySaved) && !p.local && setup.provider?.kind === k,
      },
      chat: null,
      vision: null,
    });
  };

  async function saveKey(value = key) {
    if (!value.trim() || !setup.provider) return;
    await saveSecret(SECRET_AI, value, setup.provider.baseUrl);
    setKeySaved(await secretStatus(SECRET_AI));
    setKey("");
    await update({ ...setup, provider: { ...setup.provider, hasKey: true, signedIn: false } });
  }

  const chooseModel = (id: string) => {
    const m = models?.find((x) => x.id === id);
    const chat: ModelChoice = {
      model: id,
      price: m?.price ?? knownPrice(kind ?? undefined, id),
    };
    void update({ ...setup, chat });
  };

  async function runTest() {
    if (!setup.chat) return;
    setTesting(true);
    const tested = await testModel(setup, setup.chat);
    setTesting(false);
    await update({ ...setup, chat: { ...setup.chat, tested } });
  }

  const suggested = info?.suggested ?? [];
  const localMissing = info?.local && modelsError && !isPhone();
  const installed = info?.local ? (models ?? []) : [];
  const priceOf = (id: string) => models?.find((m) => m.id === id)?.price ?? knownPrice(kind ?? undefined, id);
  const unpriced = Boolean(info && !info.local && setup.chat && !setup.chat.price && !priceOf(setup.chat.model));

  return (
    <div className="space-y-6">
      <Group label={isPhone() ? "AI provider" : "Where the model runs"} hint={info?.blurb}>
        <Select className={`${input} w-full sm:w-80`} aria-label="Where the model runs" value={kind ?? ""} onChange={(k) => k && pickProvider(k as ProviderKind)}>
          {!kind && <option value="">Pick one</option>}
          {PROVIDERS.filter((p) => !(isPhone() && p.local) || p.kind === kind).map((p) => (
            <option key={p.kind} value={p.kind}>
              {p.local ? `${p.label} · Free` : p.label}
            </option>
          ))}
        </Select>
      </Group>
      {isPhone() && info?.local && <Notice>{info.label.replace(/ \(.*\)/, "")} runs on your computer, so this coach chats there. Pick a provider above to chat on this {phoneWord()} too.</Notice>}

      <SharingSetting />

      {info && kind === "custom" && (
        <Field label="Base URL" hint="The address before /chat/completions, e.g. https://api.groq.com/openai/v1">
          <input
            className={`${input} w-full`}
            defaultValue={setup.provider?.baseUrl}
            onBlur={(e) => {
              const input = e.target;
              const baseUrl = input.value.trim();
              const provider = setup.provider;
              if (!provider || baseUrl === provider.baseUrl) return;
              // With a key saved, the system asks before the key may go to the new address.
              void (provider.hasKey ? rebindSecret(SECRET_AI, baseUrl) : Promise.resolve(true)).then((ok) => {
                if (ok) void update({ ...setup, provider: { ...provider, baseUrl } });
                else input.value = provider.baseUrl;
              });
            }}
          />
        </Field>
      )}

      {info && kind === "openrouter" && (
        <OpenRouterKey
          keySaved={setup.provider?.hasKey ? keySaved : null}
          signedIn={Boolean(setup.provider?.signedIn)}
          onSignedIn={async () => {
            setKeySaved(await secretStatus(SECRET_AI));
            if (setup.provider) await update({ ...setup, provider: { ...setup.provider, hasKey: true, signedIn: true } });
          }}
          onSaveKey={saveKey}
          onRemove={async () => {
            await deleteSecret(SECRET_AI);
            setKeySaved(null);
            if (setup.provider) await update({ ...setup, provider: { ...setup.provider, hasKey: false, signedIn: false } });
          }}
        />
      )}

      {info && !info.local && kind !== "openrouter" && (
        <Group
          label="API key"
          hint={
            <>
              Kept in {isPhone() ? thisDevice() : "your computer"}&apos;s keychain.{" "}
              {info.keyUrl && (
                <button type="button" className="text-ink underline underline-offset-4" onClick={() => void openExternal(info.keyUrl!)}>
                  {keyLinkText(info.label)}
                </button>
              )}
            </>
          }
        >
          {setup.provider?.hasKey && keySaved ? (
            <div className="flex items-center gap-3 text-sm">
              <Pill tone="positive">Saved {keySaved}</Pill>
              <button
                type="button"
                className={button.ghost}
                onClick={() =>
                  setup.provider &&
                  void update({
                    ...setup,
                    provider: { ...setup.provider, hasKey: false },
                  })
                }
              >
                Replace
              </button>
              <button
                type="button"
                className={button.ghost}
                onClick={async () => {
                  await deleteSecret(SECRET_AI);
                  setKeySaved(null);
                  if (setup.provider)
                    await update({
                      ...setup,
                      provider: { ...setup.provider, hasKey: false },
                    });
                }}
              >
                Remove
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                className={`${input} min-w-0 flex-1`}
                type="password"
                placeholder={info.keyHint ?? "Key"}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void saveKey()}
              />
              <button type="button" className={button.primary} disabled={!key.trim()} onClick={() => void saveKey()}>
                Save key
              </button>
            </div>
          )}
        </Group>
      )}

      {localMissing && (
        <div className="space-y-2 rounded-md bg-raised p-4 text-sm">
          <p className="font-medium">{info!.label.replace(/ \(.*\)/, "")} isn&apos;t running on this computer yet.</p>
          {kind === "ollama" ? (
            <ol className="list-decimal space-y-1 pl-5 text-muted">
              <li>
                <button type="button" className="text-ink underline underline-offset-4" onClick={() => void openExternal("https://ollama.com/download")}>
                  Download Ollama
                </button>{" "}
                and open it.
              </li>
              <li>
                In a terminal, run <code className="rounded bg-surface px-1.5 py-0.5 text-ink">ollama pull qwen3:8b</code> (about 5 GB).
              </li>
              <li>Come back here; Lactic finds it by itself.</li>
            </ol>
          ) : (
            <p className="text-muted">Open LM Studio, download a model, and turn on its local server (Developer tab).</p>
          )}
        </div>
      )}

      {info?.local && installed.length > 0 && suggested.length > 0 && !installed.some((m) => suggested.some((s) => s.id === m.id)) && (
        <Notice>
          None of the models on this computer are ones we&apos;ve seen use tools reliably. Try{" "}
          <code className="rounded bg-surface px-1.5 py-0.5 text-ink">ollama pull {suggested.find((s) => s.pick)?.id}</code>, or run &ldquo;Test this model&rdquo; on yours.
        </Notice>
      )}

      {ready && (
        <ModelPicker
          key={kind}
          options={(info?.local
            ? installed.map((m) => ({
                ...suggested.find((s) => s.id === m.id),
                id: m.id,
                label: m.id,
              }))
            : suggested
          ).map((s) => ({
            id: s.id,
            label: s.label,
            note: s.note,
            pick: s.pick,
          }))}
          models={models ?? []}
          allowOther={!info?.local}
          value={setup.chat?.model ?? ""}
          priceOf={priceOf}
          error={modelsError && !info?.local ? `Couldn't list models (${modelsError}); pick a suggestion or type a name.` : null}
          onPick={chooseModel}
        >
          {setup.chat && (
            <>
              <button type="button" className={button.secondary} disabled={testing} onClick={() => void runTest()}>
                {testing ? "Testing…" : "Test"}
              </button>
              {setup.chat.tested && !testing && (
                <Pill tone={setup.chat.tested.ok ? (setup.chat.tested.tools ? "positive" : "warning") : "negative"}>
                  {setup.chat.tested.ok ? (setup.chat.tested.tools ? `Works, uses tools · ${setup.chat.tested.seconds}s` : `Answers · ${setup.chat.tested.seconds}s`) : "Didn't work"}
                </Pill>
              )}
            </>
          )}
        </ModelPicker>
      )}

      {setup.chat && (setup.chat.tested?.note || unpriced) && (
        <div className="space-y-2">
          {setup.chat.tested?.note && <Result ok={setup.chat.tested.ok}>{setup.chat.tested.note}</Result>}
          {unpriced && (
            <p className="text-sm text-muted">Lactic doesn&apos;t know this model&apos;s price, so the monthly limit can&apos;t count it. Set a spending limit with {info?.label} too.</p>
          )}
        </div>
      )}

      {info && !info.local && setup.chat && (
        <WebSearchSetting on={Boolean(setup.webSearch)} supported={webSearchSupported(setup)} onChange={(webSearch) => void update({ ...setup, webSearch })} />
      )}

      {info && <ModelGuide local={info.local} />}

      {info && !info.local && (
        <Field label="Monthly limit" hint="The coach pauses for the month once replies cost this much. Set a limit on the key too.">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted">$</span>
            <input
              className={`${input} w-24`}
              inputMode="decimal"
              defaultValue={setup.monthlyCapUsd ?? ""}
              placeholder="None"
              onBlur={(e) => {
                const v = e.target.value.trim();
                void update({
                  ...setup,
                  monthlyCapUsd: v === "" ? null : Math.max(0, Number(v) || 0),
                });
              }}
            />
          </div>
        </Field>
      )}
    </div>
  );
}

/** On a phone: whether the coach may share the rider's training with the company it runs on (ai/sharing.ts). */
function SharingSetting() {
  const state = useSharing();
  if (!state) return null;
  const on = state.sharing === "allowed";
  return (
    <SwitchRow
      label={`Share my training with ${state.company.name}`}
      hint={`Your coach needs this to work on this ${phoneWord()}.${on ? " Turn it off to stop sharing." : ""}`}
      on={on}
      onChange={(next) => (next ? askSharing() : void answerSharing(state.company, false))}
    />
  );
}

/** Lets the built-in coach search the web (OpenRouter only). Off until the rider turns it on. */
function WebSearchSetting({ on, supported, onChange }: { on: boolean; supported: boolean; onChange: (on: boolean) => void }) {
  const active = on && supported;
  return (
    <div className="flex items-start gap-3">
      <button
        type="button"
        role="switch"
        aria-checked={active}
        aria-label="Search the web"
        disabled={!supported}
        onClick={() => onChange(!active)}
        className="mt-0.5 flex-none disabled:opacity-50"
      >
        <span className={`relative inline-block h-5 w-9 rounded-full transition-colors ${active ? "bg-primary" : "bg-active"}`}>
          <span className={`absolute top-0.5 size-4 rounded-full transition-all ${active ? "left-[1.125rem] bg-on-primary" : "left-0.5 bg-muted"}`} />
        </span>
      </button>
      <div className="text-sm">
        <span className="block font-medium">Search the web</span>
        <span className="block text-muted">
          {supported ? "For gear, prices and other things that change. Only the search words leave Lactic. 1 to 2¢ a search." : "Needs an OpenRouter key."}
        </span>
      </div>
    </div>
  );
}

/** What makes a good coach model, what to avoid, and what leaves the computer. */
function ModelGuide({ local }: { local: boolean }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">Which model should I use?</summary>
      <div className="space-y-3 pt-3 text-muted">
        <p>
          The coach looks up your plan, rides and recovery with tools, then explains what it found. So the model has to be good at calling tools and following instructions; raw size matters
          less. &ldquo;Test this model&rdquo; checks exactly that.
        </p>
        <p>
          <span className="font-medium text-ink">Good picks.</span> Claude Haiku 5.5 is the best value: reliable with tools and under $1 a month for daily use. Claude Sonnet 5.5 coaches most
          thoughtfully for about $14. Open models on OpenRouter (GLM 5.3, Kimi K2.6, DeepSeek V4.1 Flash) are cheap and solid. On your own computer, Qwen 3 8B is the smallest that works;
          Qwen 3.8 27B is much better if you have 32 GB of memory.
        </p>
        <p>
          <span className="font-medium text-ink">Skip these.</span> Models under about 7B (Llama 3.2 3B, Phi, Gemma 2B): they garble tool calls and make numbers up. Models without tool
          support, and heavily shrunk downloads (Q3, Q2). Top-end models like Claude Opus or Fable, GPT Pro or Gemini Argon: they cost several times more and a training coach won&apos;t
          notice the difference.
        </p>
        <p>
          <span className="font-medium text-ink">Privacy.</span>{" "}
          {local
            ? "This model runs on your computer, so your training data never leaves it."
            : "Each reply sends the parts of your training the coach looked up (plan, rides, recovery, weight) to the provider you chose. Your API key stays in your keychain. On OpenRouter you can limit routing to providers that don't keep or train on prompts in its privacy settings." +
              (isPhone() ? "" : " For nothing to leave your computer, use Ollama or LM Studio.")}
        </p>
      </div>
    </details>
  );
}

const OTHER = "__other";

/**
 * OpenRouter's key: Sign in with OpenRouter makes one for Lactic (openrouter-signin.ts); pasting a
 * key still works for riders who keep their own.
 */
function OpenRouterKey({
  keySaved,
  signedIn,
  onSignedIn,
  onSaveKey,
  onRemove,
}: {
  keySaved: string | null;
  signedIn: boolean;
  onSignedIn: () => Promise<void>;
  onSaveKey: (key: string) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(!canSignIn());
  const [key, setKey] = useState("");
  async function signIn() {
    setError(null);
    setWaiting(true);
    try {
      await signInWithOpenRouter();
      await onSignedIn();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!/started again|cancel/i.test(message)) setError(message);
    } finally {
      setWaiting(false);
    }
  }

  if (keySaved)
    return (
      <Group label="OpenRouter">
        <div className="flex items-center gap-3 text-sm">
          <Pill tone="positive">{signedIn ? "Signed in" : `Key saved ${keySaved}`}</Pill>
          <button type="button" className={button.ghost} onClick={() => void onRemove()}>
            {signedIn ? "Sign out" : "Remove"}
          </button>
        </div>
      </Group>
    );

  return (
    <Group
      label="OpenRouter"
      hint={
        pasting ? (
          <button type="button" className="text-ink underline underline-offset-4" onClick={() => void openExternal("https://openrouter.ai/keys")}>
            Get an OpenRouter key
          </button>
        ) : waiting ? (
          "Finish signing in on OpenRouter's page."
        ) : undefined
      }
    >
      {canSignIn() && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={button.primary} disabled={waiting} onClick={() => void signIn()}>
            {waiting ? "Waiting for OpenRouter…" : "Sign in with OpenRouter"}
          </button>
          {waiting ? (
            !isPhone() && (
              <button type="button" className={button.ghost} onClick={() => void cancelOpenRouterSignIn()}>
                Cancel
              </button>
            )
          ) : (
            !pasting && (
              <button type="button" className="text-sm text-muted underline underline-offset-4" onClick={() => setPasting(true)}>
                Paste a key instead
              </button>
            )
          )}
        </div>
      )}
      {error && <Notice tone="negative">{error}</Notice>}
      {pasting && !waiting && (
        <div className="flex gap-2">
          <input
            className={`${input} min-w-0 flex-1`}
            type="password"
            aria-label="OpenRouter key"
            placeholder="sk-or-…"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void onSaveKey(key)}
          />
          <button type="button" className={canSignIn() ? button.secondary : button.primary} disabled={!key.trim()} onClick={() => void onSaveKey(key)}>
            Save key
          </button>
        </div>
      )}
    </Group>
  );
}

/** "Get an OpenRouter key", "Get a Google Gemini key": one text node so the underline runs unbroken. */
function keyLinkText(label: string): string {
  const name = label.replace(/\s*\(.*\)\s*$/, "");
  return `Get ${/^[aeiou]/i.test(name) ? "an" : "a"} ${name} key`;
}

/** The model as one dropdown: the suggestions (or the models on this computer), plus "Other model…" for any name. */
function ModelPicker({
  options,
  models,
  allowOther,
  value,
  priceOf,
  error,
  onPick,
  children,
}: {
  options: { id: string; label: string; note?: string; pick?: boolean }[];
  models: ModelInfo[];
  allowOther: boolean;
  value: string;
  priceOf: (id: string) => { input: number; output: number } | null | undefined;
  error: string | null;
  onPick: (id: string) => void;
  /** Beside the dropdown: the Test button and its result. */
  children?: React.ReactNode;
}) {
  const listed = options.find((o) => o.id === value);
  const [other, setOther] = useState(false);
  const selected = listed ? value : other || value ? OTHER : "";
  const p = value ? priceOf(value) : null;
  const hint = [listed?.note, p ? `${formatMonthly(monthlyEstimate(p))} a month` : null].filter(Boolean).join(" · ");
  return (
    <Group label="Model" hint={error ?? (hint || undefined)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Select
          className={`${input} min-w-0 flex-1 sm:w-80 sm:flex-none`}
          aria-label="Model"
          value={selected}
          onChange={(id) => {
            if (id === OTHER) return setOther(true);
            setOther(false);
            if (id) onPick(id);
          }}
        >
          {!selected && <option value="">Pick a model</option>}
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.pick ? `${o.label} · Recommended` : o.label}
            </option>
          ))}
          {allowOther && <option value={OTHER}>Other model…</option>}
        </Select>
        {children}
      </div>
      {selected === OTHER && <ModelSearch models={models} value={value} onPick={onPick} />}
    </Group>
  );
}

function ModelSearch({ models, value, onPick }: { models: ModelInfo[]; value: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const hits = q.length < 2 ? [] : models.filter((m) => `${m.id} ${m.name ?? ""}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
  return (
    <div className="space-y-1">
      <input
        className={`${input} w-full`}
        placeholder={models.length ? `Search ${models.length} models, or type a name` : "Type a model name"}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && q.trim() && (onPick(q.trim()), setQ(""))}
      />
      {hits.length > 0 && (
        <ul className="rounded-md border border-line text-sm">
          {hits.map((m) => (
            <li key={m.id}>
              <button type="button" className="flex w-full justify-between gap-3 px-3 py-1.5 text-left hover:bg-raised" onClick={() => (onPick(m.id), setQ(""))}>
                <span className="truncate">{m.name ?? m.id}</span>
                {m.price && (
                  <span className="num flex-none text-xs text-faint">
                    ${m.price.input.toFixed(2)} / ${m.price.output.toFixed(2)}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {value && !models.some((m) => m.id === value) && <p className="text-xs text-muted">Using {value}</p>}
    </div>
  );
}

// --- external (MCP) -----------------------------------------------------------------------------

interface McpSetup {
  url: string | null;
  token: string | null;
  command: string;
  claudeConfig: string | null;
  claudeAdded?: boolean;
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={button.small}
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}

/** With the built-in coach, AI apps can still connect over MCP. */
function AlongsideSetup({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="space-y-4">
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4 accent-[var(--accent)]" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span>
          <span className="block text-sm font-medium">Let AI apps connect too</span>
          <span className="block text-sm text-muted">Claude Desktop and other MCP apps can read your training and suggest changes.</span>
        </span>
      </label>
      {on && <ExternalSetup />}
    </div>
  );
}

export function ExternalSetup() {
  const [mcp, setMcp] = useState<McpSetup | null>(null);
  const [claude, setClaude] = useState<{ ok: boolean; message: string } | null>(null);
  useEffect(() => {
    if (isDesktop) void invoke<McpSetup>("mcp_setup").then(setMcp);
  }, []);

  async function addToClaude() {
    try {
      await invoke<string>("mcp_install_claude");
      void invoke<McpSetup>("mcp_setup").then(setMcp);
      setClaude({
        ok: true,
        message: "Added. Quit and reopen Claude Desktop, then ask it “How's my training going?”",
      });
    } catch (e) {
      setClaude({ ok: false, message: String(e) });
    }
  }

  const json = mcp ? JSON.stringify({ mcpServers: { lactic: { command: mcp.command, args: ["--mcp"] } } }, null, 2) : "";
  return (
    <div className="space-y-5 rounded-lg border border-line p-5">
      {!isDesktop && <Notice>Connecting an AI app needs the Lactic desktop app.</Notice>}
      <p className="text-sm text-muted">
        You talk to the coach in that app, not in Lactic. It reads your numbers from Lactic while Lactic is open, and anything it suggests waits here for you to apply or dismiss.
      </p>
      <div className="space-y-3">
        <div>
          <p className="font-medium">Claude Desktop</p>
          <p className="text-sm text-muted">
            One click adds Lactic to Claude Desktop. Claude can then read your plan, rides, fitness and recovery, and propose changes that you approve here.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {mcp?.claudeAdded ? (
            <Pill tone="positive">Added to Claude Desktop</Pill>
          ) : (
            <button type="button" className={button.primary} disabled={!isDesktop} onClick={() => void addToClaude()}>
              Add to Claude Desktop
            </button>
          )}
          <button type="button" className={button.ghost} onClick={() => void openExternal("https://claude.ai/download")}>
            Get Claude Desktop
          </button>
        </div>
        {claude && <Result ok={claude.ok}>{claude.message}</Result>}
      </div>
      {mcp && (
        <details className="space-y-3 text-sm">
          <summary className="cursor-pointer font-medium">Other AI apps</summary>
          <div className="space-y-4 pt-3">
            <div className="space-y-2">
              <p className="text-muted">Apps that start a server from a command (Cursor, Claude Code, LM Studio, and most MCP apps):</p>
              <pre className="overflow-x-auto rounded-md bg-raised p-3 text-xs">{json}</pre>
              <Copy text={json} />
            </div>
            {mcp.url && (
              <div className="space-y-2">
                <p className="text-muted">Apps that connect to a URL on this computer: use this address with the token as a Bearer header. Lactic has to be open.</p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-raised px-2 py-1.5 text-xs">{mcp.url}</code>
                  <Copy text={mcp.url} />
                </div>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-raised px-2 py-1.5 text-xs">{mcp.token ? `${mcp.token.slice(0, 6)}…` : ""}</code>
                  {mcp.token && <Copy text={mcp.token} />}
                </div>
              </div>
            )}
            <p className="text-muted">ChatGPT only connects to servers on the internet, so it can&apos;t reach Lactic on your computer yet.</p>
            <p className="text-muted">
              Whichever app you use, pick a model that is good with tools: Claude Sonnet 5.5 or Opus 5.5 in Claude Desktop, or, in an app running a model on this computer, something at least
              the size of Qwen 3 8B. Small local models garble tool calls.
            </p>
          </div>
        </details>
      )}
    </div>
  );
}
