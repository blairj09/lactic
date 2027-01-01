// First run: a few short steps (about you with FTP, the trainer, and on a computer the phone), and
// they're riding. The rest of
// setup (week and goal, rides, what to track, the coach) waits on Today's "Finish setting up" list,
// which opens each of those steps here on its own (web/app/finish-setup.tsx).

import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import Dialog from "@/components/dialog";
import { button, Result } from "@/components/ui";
import { MarkTile, Wordmark } from "~/app/brand";
import { getSetting, setSetting } from "~/settings/store";
import { ProfileForm, saveProfile, useProfile } from "~/setup/profile";
import { applyTestDrive, watchTestDrive, type TestDrive } from "~/handoff/handoff";
import { TestDriveRide, testDriveHint } from "~/handoff/sheet";
import { defaultWeek, saveWeek, WeekForm } from "~/setup/week";
import { GearSetup } from "~/setup/gear";
import { RideSources } from "~/setup/bring-rides";
import { HealthSetup } from "~/setup/health";
import { CoachSetupPanel } from "~/setup/coach";
import { builtinReady, coachSetup, keepCoachChoice, SECRET_AI } from "~/ai/settings";
import { secretStatus } from "~/platform/secrets";
import { revalidatePath } from "~/shims/next-cache";
import { FeatureChoice } from "~/setup/features";
import { currentSupplements, storeSupplements, SupplementRows, type SupplementValues } from "~/setup/sports";
import { HeartSetup } from "~/setup/heart";
import { sports, type Sports } from "@/lib/sports";
import { saveFeatures } from "~/settings/features";
import { FEATURES_SETTING, parseFeatures, type Features } from "@/lib/features";
import { RestoreButton } from "~/data/restore-panel";
import { isDesktop, isPhone, thisDevice } from "~/platform/native";
import { PairPhone } from "~/phone/settings";
import { PhoneSleepSetup } from "~/phone/setup-health";
import { SOLO } from "~/phone/welcome";
import { createClient } from "~/db/supabase-client";
import {
  FINISH_SETUP,
  markSetupDone,
  type LaterStep,
} from "@/lib/finish-setup";

const STEPS = [
  { id: "you", title: "About you", line: "So your workouts fit you." },
  { id: "gear", title: "Your trainer", line: "Spin the pedals to wake it." },
  // Runners who don't ride, on a phone: Apple Health and a heart rate strap. Hidden while running is (sports.ts).
  { id: "heart", title: "Your heart rate", line: "Runs go to your watch and come back with time in target." },
  // Optional, and only on a computer: skipped, it waits on Today's list.
  {
    id: "phone",
    title: "Your phone",
    line: "Optional. It reads Apple Health and can run your rides. Syncs with this computer over Wi-Fi.",
  },
  // Later, one at a time from Today's "Finish setting up".
  {
    id: "week",
    title: "Your week and goal",
    line: "Lactic plans around the time you have.",
  },
  {
    id: "track",
    title: "Sleep and weight",
    line: "Rides and your plan are always on. Add these if you want them.",
  },
  {
    id: "sleep",
    title: "Sleep and recovery",
    line: "Last night's sleep gives you a recovery score each morning.",
  },
  {
    id: "rides",
    title: "Bring your training",
    line: "You're not starting from zero. Your past rides set your fitness, FTP and plan from where you are. Sleep gives you a daily recovery score.",
  },
  { id: "coach", title: "Your coach", line: "Pick a coach, or go without." },
] as const;
type StepId = (typeof STEPS)[number]["id"];
type Step = (typeof STEPS)[number];

/** The desktop app on a computer, where a phone pairs. */
const computer = isDesktop && !isPhone();

/** The first run: what's trained, what its first session needs, and on a computer the chance to pair a phone. */
export function firstSteps(trains: Sports, onComputer = computer): StepId[] {
  const gear: StepId[] = trains.cycling ? ["gear"] : trains.running && !onComputer ? ["heart"] : [];
  return ["you", ...gear, ...(onComputer ? (["phone"] as StepId[]) : [])];
}

/** A step's title and line for what the rider chose to track and train. */
function stepText(s: Step, tracking: Features, trains: Sports) {
  if (s.id === "phone" && !trains.cycling)
    return { ...s, line: `Optional. It reads Apple Health${trains.running ? " and sends runs to your Watch" : ""}. Syncs with this computer over Wi-Fi.` };
  if (s.id === "rides" && (!tracking.recovery || isPhone()))
    return {
      title: "Bring your training",
      line: "You're not starting from zero. Your past rides set your fitness, FTP and plan from where you are.",
    };
  return s;
}

/** `steps` and `step` draw the progress bar on the first run; a later step on its own has none. */
function Frame({
  step,
  steps,
  tracking,
  trains,
  onClose,
  children,
  footer,
}: {
  step: Step;
  /** In a dialog over Today rather than on its own screen. */
  onClose?: () => void;
  steps: Step[] | null;
  tracking: Features;
  trains: Sports;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  const s = stepText(step, tracking, trains);
  const at = steps ? steps.indexOf(step) : -1;
  if (onClose)
    return (
      <Dialog title={s.title} line={s.line} wide onClose={onClose}>
        {children}
        <div className="mt-6 flex flex-row-reverse items-center justify-end gap-4">{footer}</div>
      </Dialog>
    );
  return (
    <div className="min-h-screen bg-ground">
      <div className="lactic-drag lactic-titlebar flex h-12 items-center px-5">
        <Wordmark />
      </div>
      <div className="mx-auto max-w-2xl px-5 pt-6 pb-28">
        {steps && (
          <>
            <ol
              className="mb-8 grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
              }}
              aria-label="Setup progress"
            >
              {steps.map((x, i) => (
                <li
                  key={x.id}
                  className={`h-1 rounded-full ${i <= at ? "bg-accent" : "bg-line"}`}
                  aria-current={i === at ? "step" : undefined}
                />
              ))}
            </ol>
            <p className="num mb-1 text-sm text-muted">
              Step {at + 1} of {steps.length}
            </p>
          </>
        )}
        <h1 className="text-2xl font-semibold tracking-tight">{s.title}</h1>
        <p className="mt-1 mb-8 text-muted">{s.line}</p>
        {children}
      </div>
      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-ground/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-5 py-4">
          {footer}
        </div>
      </div>
    </div>
  );
}

/** Pairs the rider's iPhone, which sends its data here; the app then starts over on it. */
function FromPhoneButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="font-medium text-ink underline underline-offset-2"
        onClick={() => setOpen(true)}
      >
        Bring it from your iPhone
      </button>
      {open && (
        <div
          className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/50 px-2 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-16 sm:pb-16"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="from-phone-title"
            className="relative w-full max-w-lg space-y-4 rounded-xl border border-line bg-ground p-5 text-left text-sm text-ink shadow-2xl sm:p-6"
          >
            <h2 id="from-phone-title" className="text-lg font-semibold">
              Bring your data from your iPhone
            </h2>
            <p className="text-muted">
              On your iPhone, open Lactic → Settings → Your computer and scan
              this code. Your plan, rides and settings come across, and this
              computer keeps the main copy from then on.
            </p>
            <PairPhone />
            <button
              type="button"
              className={button.ghost}
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <div className="lactic-drag grid min-h-screen place-items-center bg-ground px-6">
      <div className="max-w-md space-y-8 text-center">
        <div className="flex justify-center">
          <MarkTile size={84} />
        </div>
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight">
            Welcome to Lactic
          </h1>
          <p className="text-muted">
            A training plan that fits your week and workouts on your smart
            trainer. Free, and your data stays on {thisDevice()}.
          </p>
        </div>
        <div className="space-y-3">
          <button
            type="button"
            className={`${button.primary} h-11 w-full text-base`}
            onClick={onStart}
          >
            Get started
          </button>
          <p className="text-sm text-faint">A few quick steps and you&apos;re training.</p>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium">Your rides come with you</p>
          <ul className="flex flex-wrap justify-center gap-1.5" aria-label="Bring rides from">
            {["Zwift", "Garmin", "Wahoo", "Strava", "intervals.icu"].map((name) => (
              <li key={name} className="rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs text-muted">
                {name}
              </li>
            ))}
          </ul>
        </div>
        {isDesktop && (
          <div className="space-y-1.5 text-sm text-muted">
            <p>
              Used Lactic on another computer?{" "}
              <RestoreButton
                fresh
                className="font-medium text-ink underline underline-offset-2"
                label="Bring your data across"
              />
            </p>
            {!isPhone() && (
              <p>
                Already riding with Lactic on your iPhone? <FromPhoneButton />
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** A plan to ride from day one, until the rider sets their week and goal (left alone if one exists). */
/** The coach step counts as done with No coach, an AI app, or a built-in coach that can run (model and key). */
async function coachStepResult() {
  const setup = await coachSetup();
  if (setup.mode !== "builtin") return { ok: true, message: "" };
  const keySaved = setup.provider?.hasKey ? Boolean(await secretStatus(SECRET_AI).catch(() => null)) : false;
  return builtinReady(setup, keySaved)
    ? { ok: true, message: "" }
    : { ok: false, message: "Pick where the model runs, a model and its key, or choose No coach." };
}

async function starterPlan() {
  const { data } = await createClient()
    .from("training_plans")
    .select("id")
    .limit(1)
    .maybeSingle();
  return data ? { ok: true, message: "" } : saveWeek(defaultWeek());
}

export default function Onboarding() {
  const params = useParams();
  const navigate = useNavigate();
  return <Setup at={(params["*"] ?? "") as StepId | ""} go={(to) => navigate(`/welcome/${to}`)} leave={() => navigate("/", { replace: true })} />;
}

/** One of Today's "Finish setting up" steps, in a dialog over it. */
export function SetupStep({ step, onClose }: { step: LaterStep; onClose: () => void }) {
  // Sleep and weight leads on to Apple Health on a phone.
  const [at, setAt] = useState<StepId | "">(step);
  return <Setup at={at} go={(to) => setAt(to as StepId)} leave={onClose} dialog />;
}

function Setup({ at, go, leave, dialog = false }: { at: StepId | ""; go: (to: string) => void; leave: () => void; dialog?: boolean }) {
  // New riders opt in to each; coming back to setup shows what they picked.
  const [tracking, setTracking] = useState<Features>({
    recovery: false,
    weight: false,
  });
  // New riders pick; coming back to setup shows what they picked.
  const trains = sports();
  const [supplements, setSupplements] = useState<SupplementValues>(() => currentSupplements(sports()));
  const FIRST = firstSteps(trains);
  const step = STEPS.find((s) => s.id === at);
  // Pairing a phone is in the first run too, but from Today it's on its own.
  const first = step && !dialog && FIRST.includes(step.id);
  const steps = STEPS.filter((s) => FIRST.includes(s.id));
  const index = first ? steps.indexOf(step) : -1;
  // A later step goes back to Today when it's done (sleep follows "track" on an iPhone that tracks recovery).
  const home = () => {
    revalidatePath("/");
    leave();
  };
  // On the iPhone the first screen is the phone's own welcome (pair, or use it on its own).
  const back = () =>
    !first
      ? home()
      : index <= 0 && isPhone()
        ? void setSetting(SOLO, false)
        : go(index > 0 ? steps[index - 1].id : "");

  const profile = useProfile();
  // A lactic.fit test drive opened with "Open Lactic": its FTP fills in About you, and its ride can
  // start the rider's history (src/handoff).
  const [drive, setDrive] = useState<TestDrive | null>(null);
  const [addDriveRide, setAddDriveRide] = useState(true);
  useEffect(() => watchTestDrive(setDrive), []);
  const { loaded, setValues } = profile;
  useEffect(() => {
    if (drive && loaded) setValues((v) => ({ ...v, ftp: String(drive.ftp), ftpUnknown: false }));
  }, [drive, loaded, setValues]);
  const [week, setWeek] = useState(defaultWeek);
  useEffect(() => {
    void getSetting<unknown>(FEATURES_SETTING, null).then((saved) => {
      if (saved !== null) setTracking(parseFeatures(saved));
    });
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(
    work: () => Promise<{ ok: boolean; message: string }>,
    then: () => void | Promise<void>,
  ) {
    setBusy(true);
    setError(null);
    const r = await work().catch((e) => ({
      ok: false,
      message: e instanceof Error ? e.message : String(e),
    }));
    if (r.ok) await then();
    else setError(r.message);
    setBusy(false);
  }

  /** The end of the first run: a starter plan, the rest of setup on Today, and straight to riding. */
  async function startRiding() {
    // Sleep and weight start off (a choice on the list); a rider back in setup keeps what they picked.
    if ((await getSetting<unknown>(FEATURES_SETTING, null)) === null) await saveFeatures({ recovery: false, weight: false });
    await setSetting(FINISH_SETUP, true);
    // Today offers the tour next (src/tour); it also stays in Settings and on the "Finish setting up" list.
    await setSetting("onboarding.done", true);
    home();
  }

  /** A later step saved: tick it off Today's list. */
  async function later(id: LaterStep) {
    await markSetupDone(id, getSetting, setSetting);
    if (id === "track" && isPhone() && tracking.recovery) go("sleep");
    else home();
  }

  if (!step)
    return isPhone() ? (
      <Navigate to="/welcome/you" replace />
    ) : (
      <Welcome onStart={() => go("you")} />
    );

  const footer = (primary: React.ReactNode) => (
    <>
      <button type="button" className={button.ghost} onClick={back}>
        {first ? "Back" : "Cancel"}
      </button>
      {primary}
    </>
  );
  const continueButton = (
    onClick: () => void,
    label = first ? "Continue" : "Save",
  ) => (
    <button
      type="button"
      className={button.primary}
      disabled={busy}
      onClick={onClick}
    >
      {busy ? "Saving…" : label}
    </button>
  );
  const frame = (footerButton: React.ReactNode, children: React.ReactNode) => (
    <Frame
      step={step}
      steps={first ? steps : null}
      onClose={dialog ? home : undefined}
      tracking={tracking}
      trains={trains}
      footer={footer(footerButton)}
    >
      {children}
    </Frame>
  );

  /** Where the step after `id` is on the first run, or the end of it. */
  const next = (id: StepId) => {
    const i = FIRST.indexOf(id);
    return i >= 0 && i < FIRST.length - 1 ? () => go(FIRST[i + 1]) : null;
  };
  const go_on = (id: StepId) => () => void save(starterPlan, next(id) ?? startRiding);
  /** The last first-run step starts training; the rest continue. */
  const lastLabel = trains.cycling ? "Start riding" : "Start";

  switch (step.id) {
    case "you":
      return frame(
        continueButton(
          () =>
            void save(
              async () => {
                const r = await saveProfile(profile.values, { ride: trains.cycling, run: trains.running });
                if (!r.ok || !drive) return r;
                // Kept the test drive's FTP: record it as the test it came from.
                const kept = !profile.values.ftpUnknown && Number(profile.values.ftp) === drive.ftp;
                return applyTestDrive(drive, {
                  useFtp: kept && drive.method !== "manual",
                  addRide: addDriveRide,
                });
              },
              next("you") ?? (() => save(starterPlan, startRiding)),
            ),
          next("you") ? undefined : lastLabel,
        ),
        profile.loaded && (
          <div className="space-y-6">
            <ProfileForm
              values={profile.values}
              onChange={profile.setValues}
              error={error}
              short
              ride={trains.cycling}
              run={trains.running}
              ftpFrom={
                drive && Number(profile.values.ftp) === drive.ftp
                  ? testDriveHint(drive)
                  : undefined
              }
            />
            {drive?.ride && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Your test drive</p>
                <TestDriveRide
                  drive={drive}
                  checked={addDriveRide}
                  onChange={setAddDriveRide}
                />
                <p className="text-sm text-muted">
                  Added to your rides, so your history starts here.
                </p>
              </div>
            )}
          </div>
        ),
      );
    case "gear":
      return frame(
        continueButton(go_on("gear"), next("gear") ? undefined : lastLabel),
        <>
          <GearSetup scale={false} power={false} />
          {error && <Result ok={false}>{error}</Result>}
        </>,
      );
    case "heart":
      return frame(
        continueButton(go_on("heart"), next("heart") ? undefined : lastLabel),
        <HeartSetup />,
      );
    case "phone":
      // Paired or not, the first run ends here; on its own from Today, it's done once a phone pairs.
      return frame(
        first ? (
          <div className="flex gap-2">
            <button type="button" className={button.ghost} disabled={busy} onClick={() => void save(starterPlan, startRiding)}>
              Skip
            </button>
            {continueButton(() => void save(starterPlan, startRiding), lastLabel)}
          </div>
        ) : (
          continueButton(home, "Done")
        ),
        <PairPhone first />,
      );
    case "week":
      return frame(
        continueButton(
          () =>
            void save(
              async () => (await storeSupplements(supplements), saveWeek(week)),
              () => later("week"),
            ),
          "Build my plan",
        ),
        <>
          <WeekForm values={week} onChange={setWeek} error={error} />
          <section className="mt-8 space-y-4">
            <h3 className="font-medium">Add to your plan</h3>
            <SupplementRows values={supplements} onChange={setSupplements} />
            <p className="text-sm text-muted">Runs, hikes, swims and other workouts you record come in and count toward fatigue. Your plan may adjust.</p>
          </section>
        </>,
      );
    case "track":
      return frame(
        continueButton(
          () =>
            void save(
              async () => (
                await saveFeatures(tracking),
                { ok: true, message: "" }
              ),
              () => later("track"),
            ),
        ),
        <>
          <FeatureChoice values={tracking} onChange={setTracking} />
          <p className="mt-4 text-sm text-muted">
            Change these any time in Settings → What you track.
          </p>
        </>,
      );
    case "sleep":
      return frame(continueButton(home, "Done"), <PhoneSleepSetup />);
    case "rides":
      return frame(
        continueButton(() => void later("rides"), "Done"),
        <>
          <RideSources />
          {tracking.recovery && !isPhone() && (
            <div className="mt-6 space-y-3">
              <HealthSetup />
              <p className="text-sm text-muted">No time now? Connect your sleep later in Settings → Sleep and recovery.</p>
            </div>
          )}
        </>,
      );
    case "coach":
      return frame(
        continueButton(
          () =>
            void save(
              () => keepCoachChoice().then(coachStepResult),
              () => later("coach"),
            ),
        ),
        <>
          <CoachSetupPanel />
          {error && <Result ok={false}>{error}</Result>}
        </>,
      );
  }
}
