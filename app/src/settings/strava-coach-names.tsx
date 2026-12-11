// Settings → Connections → Strava, experimental: the built-in coach writes each posted ride's title,
// following the rider's prompt. "Try on last ride" shows what it would call the latest ride.

import { useEffect, useState } from "react";
import { button, input } from "@/components/ui";
import { AutoTextarea } from "@/components/auto-textarea";
import { ExperimentalTag } from "@/components/experimental-tag";
import { MAX_PROMPT, TITLE_STYLES } from "@/lib/strava/coach-title";
import { coachCanName, loadCoachNames, saveCoachNames, type CoachNames } from "~/integrations/strava-names";
import { previewCoachTitle } from "~/integrations/strava";

const PLACEHOLDER = "Keep it under six words. No emoji.";

export function StravaCoachNames() {
  const [settings, setSettings] = useState<CoachNames | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [trying, setTrying] = useState(false);
  const [tried, setTried] = useState<{ ok: true; title: string; usual: string; when: string } | { ok: false; message: string } | null>(null);

  useEffect(() => {
    void loadCoachNames().then(setSettings);
    void coachCanName().then(setReady);
  }, []);

  if (!settings || ready === null) return null;
  const on = settings.on && ready;

  const save = (next: CoachNames) => {
    setSettings(next);
    void saveCoachNames(next);
  };

  async function tryIt() {
    setTrying(true);
    setTried(null);
    void saveCoachNames(settings!);
    try {
      const r = await previewCoachTitle(settings!);
      const when = new Date(r.ride.startedAt).toLocaleDateString("en-US", { weekday: "long" });
      setTried({ ok: true, title: r.title, usual: r.usual, when });
    } catch (e) {
      setTried({ ok: false, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setTrying(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Coach names rides"
          disabled={!ready}
          onClick={() => save({ ...settings, on: !settings.on })}
          className="mt-0.5 flex-none disabled:opacity-50"
        >
          <span className={`relative inline-block h-5 w-9 rounded-full transition-colors ${on ? "bg-primary" : "bg-active"}`}>
            <span className={`absolute top-0.5 size-4 rounded-full transition-all ${on ? "left-[1.125rem] bg-on-primary" : "left-0.5 bg-muted"}`} />
          </span>
        </button>
        <div>
          <span className="flex flex-wrap items-center gap-2 font-medium">
            Coach names rides <ExperimentalTag where="Settings → Connections → Strava" />
          </span>
          <span className="block text-muted">
            {ready ? "Your coach writes each ride's title. If it can't, the workout's name is used." : "Needs the built-in Coach. Set it up in Settings → Coach."}
          </span>
        </div>
      </div>
      {on && (
        <div className="space-y-2 sm:pl-12">
          <div className="space-y-2">
            <span className="block font-medium">Style</span>
            <div role="radiogroup" aria-label="Style" className="flex flex-wrap gap-1.5">
              {TITLE_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.style === st.id}
                  onClick={() => save({ ...settings, style: st.id })}
                  className={`h-8 rounded-full border px-3 text-sm font-medium transition-colors ${settings.style === st.id ? "border-primary bg-primary text-on-primary" : "border-control bg-surface hover:bg-raised"}`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <span className="block text-muted">{TITLE_STYLES.find((st) => st.id === settings.style)?.line}</span>
          </div>
          <label className="block space-y-2 pt-1">
            <span className="block font-medium">
              {settings.style === "own" ? "How to name them" : <>Add your own <span className="font-normal text-muted">(optional)</span></>}
            </span>
            <AutoTextarea
              className={`${input} block h-auto w-full py-2 leading-5`}
              rows={2}
              maxRows={6}
              maxLength={MAX_PROMPT}
              placeholder={PLACEHOLDER}
              value={settings.prompt}
              onChange={(e) => setSettings({ ...settings, prompt: e.target.value })}
              onBlur={() => void saveCoachNames(settings)}
            />
          </label>
          <button type="button" className={button.secondary} onClick={() => void tryIt()} disabled={trying}>
            {trying ? "Asking your coach…" : "Try on last ride"}
          </button>
          {tried &&
            (tried.ok ? (
              <div className="rounded-md border border-line bg-raised px-3 py-2">
                <span className="block font-medium">“{tried.title}”</span>
                <span className="block text-muted">
                  {tried.when}&apos;s ride · was “{tried.usual}”
                </span>
              </div>
            ) : (
              <p role="alert" className="text-negative">
                {tried.message}
              </p>
            ))}
        </div>
      )}
    </div>
  );
}
