"use client";

import Link from "next/link";
import { Suspense, lazy, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { isRiding, setLiveRide } from "@/lib/live-ride";
import { useRideAway } from "@/lib/ride-away";
import { POWER_SOURCE_PREF, SensorHub, isWebBluetoothAvailable, type PowerSource } from "@/lib/ble/sensor-hub";
import { rampTestFtp, twentyMinuteTestFtp } from "@/lib/engine/ftp";
import { isRampTest, type Levels, type Session } from "@/lib/engine/library";
import { DIFFICULTIES } from "@/lib/engine/feedback";
import { intervalAt, intervals, scaleWorkout, targetWattsAt, workoutDuration, type Workout } from "@/lib/engine/workout";
import { workoutFromFile } from "@/lib/engine/erg";
import { AutoPause, easeIn } from "@/lib/ride/auto-pause";
import { AutoStart } from "@/lib/ride/auto-start";
import { BLOCKS, DEFAULT_BLOCK, EXTEND_KINDS, clampMinutes, defaultExtendWatts, extendWorkout, extensionMinutes, type ExtendKind, type Extension } from "@/lib/ride/extend";
import { templateById } from "@/lib/engine/templates";
import { customKey, isTwentyMinuteTest, libraryKey, librarySession as starterSession, libraryWorkout, WORKOUT_LIBRARY, type LibraryWorkout } from "@/lib/engine/workout-library";
import FavoriteButton from "@/components/favorite-button";
import { ROAD_BIKE, virtualStep } from "@/lib/engine/virtual-speed";
import { freshVirtualPower, generatedCourse, type VirtualCourse } from "@/lib/engine/course/virtual";
import { ROUTE_START, advanceRoute, legAt, planRoute, pointAt, rideOn, routeCourse, routeSettings, smoothGrade, trainerGrade, FEEL_MAX, FEEL_MIN, type RouteFinish, type RouteRide } from "@/lib/engine/course/route-plan";
import { partDone, routeElevation, routeLive, routeNumbers, routePath, routesKey } from "@/lib/ride/route-live";
import RoutePicker, { WHOLE_ROUTE, miles, pickedParts, type PartsPick, type RouteChoice } from "./route-picker";
import RouteCard from "./route-card";
import { useRouteBike } from "./route-bike";
import { HEAD_UNIT_FIELDS, withHeadUnitFields, withRouteFields } from "@/lib/ride/field-pages";
import { readUnits } from "@/lib/units";
import { RideClock } from "@/lib/ride/clock";
import { thinRoute } from "@/lib/engine/ride-detail";
import { rideTotals } from "@/lib/ride/totals";
import { checkpointDue, type RideCheckpoint } from "@/lib/ride/checkpoint";
import { checkpointFor, clearCheckpoint, writeCheckpoint } from "~/ride/checkpoint-store";
import type { RideResume } from "@/lib/ride/resume";
import { setRideKeeper } from "~/ride/resume-store";
import { ResumedRide, UpdatePill, UpdatingRide } from "./update-ride";
import { SPRINT_GRADE, GRADE_MIN, GRADE_MAX, allOutAt, clampGrade, freeRideAt } from "@/lib/ride/sprint";
import { blankWorkout } from "@/lib/engine/workout-edit";
import type { CustomWorkout } from "@/lib/custom-workouts";
import { canStartRide, startNeeds, type StartRide } from "@/lib/ride/start";
import { addIntensityChange, riddenProfile, riddenWorkout, type IntensityChange } from "@/lib/ride/intensity";
import { ERG_STEP, addErgChange, clampErg, defaultErg, ergWorkout, type ErgChange } from "@/lib/ride/erg";
import { UNDO_SECONDS, adaptable, applyFactors, judge, readAt, readRep, sameKind, workReps, type Adaptation, type Change } from "@/lib/ride/adapt";
import { useExperiments } from "@/lib/use-experiments";
import Nav from "@/components/nav";
import { Notice, Page, Panel, Segmented, button, input } from "@/components/ui";
import { saveAppRide } from "../actions";
import { deleteCustomWorkout, deleteRoute, phoneRideFields, saveCustomWorkout, saveRideFields, saveRouteFile, setFavorite } from "./actions";
import type { SavedRoute } from "@/lib/routes";
import { allFields, pagesOf, standardSets, type RideSets } from "@/lib/ride/field-pages";
import { liveNumbers, showFields, type FieldInputs } from "@/lib/ride/fields";
import { MetricRegistry } from "@/lib/sdk/metrics";
import FieldEditor from "./field-editor";
import KeepOrDiscard, { RideNumbers } from "./keep-or-discard";
import WorkoutChart from "./workout-chart";
import { holdCoachShortcut } from "../coach/open";
import { holdNewDayRefresh } from "@/lib/new-day";
import RideResult from "../ride-result";
import { EMPTY_SURVEY, SurveyFields, skipRide, surveyAnswers, type SurveyDraft } from "../ride-survey";
import { saveRideFeedback } from "../ride-feedback";
import { StartBar } from "./start-bar";
import { OVERLAY_SIZES, PlayerView, formatTime, isDocked, pausedMidRide, type AdaptNotice, type PlayerControls, type PlayerData } from "./player";
import RideNow, { DEFAULT_LIBRARY, librarySession, type LibraryChoice, type RideSource, type SuggestedRide, type TodayPick, type Trainer } from "./ride-now";
import SensorPanel from "./sensor-panel";
import DemoGear, { countDemoRide, noteDemoRide } from "~/demo/gear";
import { usePipWindow, type OverlayFullScreen } from "./use-pip-window";
import OverlayPortal from "./overlay-portal";
import { LiveActivityHost } from "~/phone/live-activity";
import { PhoneRide } from "./phone-ride";
import { usePageKeys } from "./field-grid";
import { RemoteHost } from "~/ride/remote";
import { pluginFieldOptions, usePluginFields, usePlugins } from "~/plugins/ride-fields";
import { RidingOnComputer, useComputerRide, type AwayRide } from "~/phone/remote";
import { useKeepAwake } from "~/platform/keep-awake";
import { APP_START_EVENT, useTrainingApp } from "~/ride/app-start";
import { isDesktop, isPhone, phoneWord } from "~/platform/native";
import { useWatchHeart } from "~/ride/watch-heart";
import { HEART_SOURCE_PREF, readHeartSource } from "@/lib/ble/heart-source";
import { isDemo } from "~/demo/flag";
import type { TracePoint } from "./workout-chart";
import WorkoutEditor from "./workout-editor";
import SendToKaroo from "./send-to-karoo";
import RampTestResult from "./ramp-test-result";

const PhoneRouteMap = lazy(() => import("./route-map"));
/** A file's bytes as base64, for a server action. */
function base64Of(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const OVERLAY_PREF = "ride.overlayOnStart";
const FREE_RIDE_NAME = "Free ride";

/** The chart's x axis in a free ride with another app on the trainer: the ride so far and five minutes on, no targets. */
function appRideWorkout(position: number): Workout {
  return { name: FREE_RIDE_NAME, segments: [{ kind: "freeRide", duration: Math.max(600, position + ERG_AHEAD) }] };
}

/** What the overlay does over full-screen apps on this computer (see OverlayFullScreen). */
const FULL_SCREEN_NOTE: Record<OverlayFullScreen, string> = {
  floats: "It stays on top of full-screen apps too.",
  browser: "It stays on top of other windows, but not over an app in macOS full screen: make that app a window filling the screen instead (Option-click its green button).",
  windows:
    "It stays on top of full-screen apps in borderless or windowed mode. Nothing can show over a game in exclusive full screen, so if the overlay disappears when the game fills the screen, set the game's display mode to borderless or windowed.",
  x11: "It stays on top of other windows. Some desktops put a full-screen app above everything, so if the overlay disappears, run that app as a window filling the screen (maximized or borderless) instead.",
  wayland:
    "On Wayland, apps can't keep their own windows on top, so turn it on once the overlay opens: click it, then press Alt+Space and pick Always on Top (GNOME), or Alt+F3 and pick More Actions, Keep Above Other Windows (KDE). Run the other app as a window filling the screen, not full screen.",
};
const OVERLAY_SIZE_PREF = "ride.overlaySize";
const SPRINT_GRADE_PREF = "ride.sprintGrade";
/** "0" when the last free ride had ERG off (a road at a grade), so the next one starts that way. */
const FREE_ERG_PREF = "ride.freeErg";
const AUTO_START_PREF = "ride.autoStart";
const EXTEND_KIND_PREF = "ride.extendKind";
const EXTEND_BLOCK_PREF = "ride.extendBlock";
const UPCOMING = 4;
/** Seconds of the current free ERG target drawn past the playhead. */
const ERG_AHEAD = 300;

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

type RideScreenProps = Parameters<typeof RideOnThisDevice>[0];

/** A ride's recording, handed to `onFinished` instead of being saved. */
export interface FinishedRide {
  name: string;
  startedAt: string;
  ftp: number;
  watts: number[];
  heartRate: number[];
  cadence: number[];
  /** The library's ramp test, unedited: its FTP can be worked out from the recording. */
  rampTest: boolean;
  /** The library's 20-minute test, unedited. */
  twentyMinuteTest: boolean;
  workout: Workout;
  /** What the chart drew: [position, watts, heart rate, cadence] each second. */
  trace: TracePoint[];
}

/**
 * The Ride tab. On an iPhone paired with a computer whose Ride page is open, the computer holds the
 * trainer: the tab opens the remote for that ride instead of a second ride screen reaching for it.
 */
export default function RideScreen(props: RideScreenProps) {
  const away = useComputerRide();
  if (away && isPhone() && !isRiding()) return <RidingOnComputerPage ride={away} />;
  return <RideOnThisDevice {...props} />;
}

function RidingOnComputerPage({ ride }: { ride: AwayRide }) {
  return (
    <>
      <Nav current="/ride" />
      <Page>
        <RidingOnComputer ride={ride} />
      </Page>
    </>
  );
}

function RideOnThisDevice({
  initialFtp,
  canSave,
  planned: plan = null,
  suggested = null,
  plannedDay,
  plannedLabel = "Today",
  levels,
  saved = [],
  favorites: initialFavorites = [],
  today,
  ftpGuess = false,
  thresholdHr = null,
  weightKg = null,
  rideFields,
  eventCourses = [],
  savedRoutes = [],
  initialRoute,
  initialSource,
  initialTrainer,
  initialWorkout,
  resumeFrom,
  header,
  hub: givenHub,
  onFinished,
}: {
  /** Shown in place of the app's top bar (the website's try-a-ride page). */
  header?: React.ReactNode;
  /** A hub whose gear was paired before the ride screen opened. */
  hub?: SensorHub;
  /**
   * A ride that is never saved (the website's try-a-ride page): End hands the recording here, and
   * the parts of the page for riders with an account (picking, editing, saving) stay hidden.
   */
  onFinished?: (ride: FinishedRide) => void;
  /** A workout to load first, by key (`library:<id>` or `custom:<id>`): Ride now from a workout's page. */
  initialWorkout?: string;
  /** A ride kept for an update's restart, by its start: the screen opens on it, paused where it was. */
  resumeFrom?: string;
  /** Weight from Settings, for W/kg fields. */
  weightKg?: number | null;
  /** The rider's ride field pages from their layout; Lactic standard when not given. */
  rideFields?: RideSets;
  eventCourses?: { id: string; name: string; profile: VirtualCourse & { hasElevation: boolean } }[];
  /** The rider's own routes (course files they opened or shared in), newest first. */
  savedRoutes?: SavedRoute[];
  /** A saved route's id to open the Virtual route tab on (a file just shared into the phone app). */
  initialRoute?: string;
  /** Where the picker opens (Today's "Something else…" opens the library, My workouts or free ride); else the plan's session first. */
  initialSource?: RideSource;
  /** A free ride opened for Zwift or another app (Start with Zwift): that app has the trainer. */
  initialTrainer?: Trainer;
  /** Threshold heart rate from Settings, for adaptive workouts to judge an easy rep. */
  thresholdHr?: number | null;
  initialFtp: number | null;
  /** FTP is still setup's guess, so a ramp test sets it straight away (with Undo) instead of asking. */
  ftpGuess?: boolean;
  canSave: boolean;
  /** The plan's session for the day, offered first. */
  planned?: Session | null;
  /** Today's suggested ride (the brief's pick, else the engine's) when it isn't the plan: offered beside it. */
  suggested?: SuggestedRide | null;
  /** The plan day (YYYY-MM-DD) `planned` is for; saving a ride of it marks it ridden. */
  plannedDay?: string;
  plannedLabel?: string;
  /** Progression levels, so library workouts match where you are. */
  levels: Levels;
  /** My workouts, saved from the editor. */
  saved?: CustomWorkout[];
  /** Favorite workout keys (`library:<id>`, `custom:<id>`), newest first. */
  favorites?: string[];
  /** Today in your time zone; set when signed in, so a workout can be sent to the Karoo. */
  today?: string;
}) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const hub = useMemo(() => {
    const h = givenHub ?? new SensorHub();
    // Before the sensor panel restores the strap: with the Apple Watch picked, it stays unpaired.
    h.setHeartSource(readHeartSource(readPref(HEART_SOURCE_PREF)));
    return h;
  }, []);
  const trial = !!onFinished;
  // Today's plan or the suggested ride: whichever is picked is the "planned" session everything else loads.
  const [todayPick, setTodayPick] = useState<TodayPick>("plan");
  const planned = todayPick === "suggested" && suggested ? suggested.session : plan;
  const state = useSyncExternalStore(hub.subscribe, hub.getState, hub.getState);
  const pip = usePipWindow();
  /** On another screen: the ride carries on here, hidden. */
  const { away, back: backToRide } = useRideAway();
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ftp, setFtp] = useState(initialFtp ?? 250);
  // Ride now from a workout's page opens with that workout loaded.
  const [opening] = useState(() => {
    if (initialWorkout?.startsWith("library:")) {
      const entry = libraryWorkout(initialWorkout.slice(8));
      return entry ? { source: "starter" as const, workout: entry.workout, starterId: entry.id, customId: null } : null;
    }
    if (initialWorkout?.startsWith("custom:")) {
      const entry = saved.find((s) => s.id === initialWorkout.slice(7));
      return entry ? { source: "custom" as const, workout: entry.workout, starterId: null, customId: entry.id } : null;
    }
    return null;
  });
  const [source, setSource] = useState<RideSource>(opening?.source ?? initialSource ?? (planned ? "planned" : "library"));
  const [library, setLibrary] = useState<LibraryChoice>(DEFAULT_LIBRARY);
  /** A .zwo file is being saved into My workouts. */
  const [importing, setImporting] = useState(false);
  /** Overlay, power source and FTP: set once, so they start collapsed. */
  const [setupOpen, setSetupOpen] = useState(false);
  const [baseWorkout, setBaseWorkout] = useState<Workout>(() => opening?.workout ?? planned?.workout ?? librarySession(DEFAULT_LIBRARY, levels).workout);
  /** The My workouts entry loaded (or just saved), so Save updates it. */
  const [customId, setCustomId] = useState<string | null>(opening?.customId ?? null);
  /** The starter library workout loaded. */
  const [starterId, setStarterId] = useState<string | null>(opening?.starterId ?? null);
  /** A ridden workout saved to My workouts to favorite it. */
  const [keptId, setKeptId] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(() => new Set(initialFavorites));
  /** The loaded workout was changed in the editor. */
  const [edited, setEdited] = useState(false);
  /** Bumped on each load, so the editor's undo history starts fresh. */
  const [loads, setLoads] = useState(0);
  /** The editor starts collapsed; New workout opens it. */
  const [editorOpen, setEditorOpen] = useState(false);
  const [ergWatts, setErgWatts] = useState(() => defaultErg(initialFtp ?? 250));
  const ergRef = useRef(ergWatts);
  const ergChanges = useRef<ErgChange[]>([{ at: 0, watts: ergWatts }]);
  const [overlaySize, setOverlaySize] = useState(1);
  const [intensity, setIntensity] = useState(100);
  /** Intensity as it moved during the ride, by workout position, so the chart keeps what was ridden. */
  const intensityChanges = useRef<IntensityChange[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(false);
  const [overlayOnStart, setOverlayOnStart] = useState(true);
  const clock = useRef(new RideClock());
  const elapsedRef = useRef(0);
  /** Seconds skipped, so the workout position can run ahead of the ride clock. */
  const offset = useRef(0);
  /** Virtual route (an experiment): the road, the parts of it to ride, and what happens at its finish. */
  const routeExperiment = useExperiments().virtual_routes;
  const [routeTab, setRouteTab] = useState(false);
  const [routeId, setRouteId] = useState<string>(
    initialRoute ? (initialRoute.includes(":") ? initialRoute : `saved:${initialRoute}`) : savedRoutes[0] ? `saved:${savedRoutes[0].id}` : eventCourses[0] ? `event:${eventCourses[0].id}` : "made-up:rolling",
  );
  /** A course file is being read and kept as a route. */
  const [addingRoute, setAddingRoute] = useState(false);
  const [routePick, setRoutePick] = useState<PartsPick>(WHOLE_ROUTE);
  const [routeFinish, setRouteFinish] = useState<RouteFinish>("ask");
  /** A workout's ERG targets hold the trainer while the route sets the speed and the map. */
  const [routeWorkout, setRouteWorkout] = useState(false);
  const routeBike = useRouteBike();
  /** Trainer feel for this ride: from Settings, and − and + while riding. */
  const [feel, setFeel] = useState(routeBike.feel);
  const feelRef = useRef(feel);
  feelRef.current = feel;
  const [routeDone, setRouteDone] = useState(false);
  /** Free ride picked at the route's finish: the ride carries on, the trainer on a flat road at `grade`. */
  const [routeFree, setRouteFree] = useState(false);
  const routeFreeRef = useRef(false);
  routeFreeRef.current = routeFree;
  const [routeToast, setRouteToast] = useState<{ title: string; line: string } | null>(null);
  /** The leg the rider was on last second, when it began (ride seconds), and till when the trainer stays flat between parts. */
  const routeLeg = useRef({ index: 0, since: 0, flatUntil: 0 });
  const sentGrade = useRef<number | null>(null);
  /** Flat-road virtual speed for every other ride; the route ride where there is one. */
  const virtual = useRef<{ distance: number; speed: number }>({ distance: 0, speed: 0 });
  const routeRide = useRef<RouteRide>(ROUTE_START);
  const virtualSpeed = useRef<number[]>([]);
  const virtualAltitude = useRef<number[]>([]);
  const virtualPlaces = useRef<({ lat: number; lng: number; t: number } | Record<string, never>)[]>([]);
  const samples = useRef<number[]>([]);
  const hrSamples = useRef<number[]>([]);
  /** Per ride second, for the ride's page: cadence, the watts asked for (null in free ride) and the interval it was in. */
  const cadenceSamples = useRef<number[]>([]);
  const targetSamples = useRef<(number | null)[]>([]);
  const intervalSamples = useRef<number[]>([]);
  const trace = useRef<TracePoint[]>([]);
  const metrics = useMemo(() => new MetricRegistry(), []);
  const plugins = usePlugins();
  /** The rider's field pages, the page on screen, and the field editor (only before a ride). */
  const [fieldSets, setFieldSets] = useState<RideSets>(() => rideFields ?? standardSets());
  // A paired iPhone's own pages: their numbers are worked out here too, for its remote (phone/remote.tsx).
  const [phoneSets, setPhoneSets] = useState<RideSets | null>(null);
  useEffect(() => {
    if (isDesktop && !isPhone()) void phoneRideFields().then(setPhoneSets);
  }, []);
  const [fieldPage, setFieldPage] = useState(0);
  const [editingFields, setEditingFields] = useState(false);
  const [savingFields, setSavingFields] = useState(false);
  const editingFieldsRef = useRef(false);
  editingFieldsRef.current = editingFields;
  const startedAt = useRef<string | null>(null);
  /** The plan day of a ride picked up after an update, which may not be the day this page opened on. */
  const resumedDay = useRef<string | undefined>(undefined);
  /** "discarded": thrown away at the end, so nothing is left to save. */
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "discarded">("idle");
  /** Discard was pressed once at the end: it asks again before the ride goes. */
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** How the ride felt, answered at the end beside Save ride: on the page, the overlay or the phone. */
  const [felt, setFeltState] = useState<SurveyDraft>(EMPTY_SURVEY);
  /** The same, for a Save pressed right after an answer. */
  const feltNow = useRef<SurveyDraft>(EMPTY_SURVEY);
  const setFelt = (next: SurveyDraft) => {
    feltNow.current = next;
    setFeltState(next);
  };
  /** Seconds of riding in the last checkpoint written (see checkpoint.ts). */
  const lastCheckpoint = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  /** The saved ride, for a link to its page. */
  const [savedId, setSavedId] = useState<string | null>(null);
  /** The library workout just saved, for how it felt when that's answered or changed after saving. */
  const [savedSession, setSavedSession] = useState<Pick<Session, "zone" | "level" | "duration" | "stress"> | null>(null);
  /** The FTP a just-saved ramp test gives, offered with a confirm. */
  const [rampResult, setRampResult] = useState<ReturnType<typeof rampTestFtp>>(null);
  /** The FTP a just-saved 20-minute test gives. */
  const [twentyResult, setTwentyResult] = useState<ReturnType<typeof twentyMinuteTestFtp>>(null);
  const lastSentTarget = useRef<number | null>(null);
  /** ERG off: the trainer simulates a road at `grade` and you ride the targets by feel. */
  const [ergOn, setErgOn] = useState(true);
  const ergOnRef = useRef(true);
  const [grade, setGrade] = useState(0);
  /** With ERG on, sprints let go of ERG and ride a road at this grade, so they aren't capped. */
  const [sprintGrade, setSprintGrade] = useState(SPRINT_GRADE);
  const sprintGradeRef = useRef(SPRINT_GRADE);
  const gradeRef = useRef(0);
  /** The grade sent while the trainer is on the road for a sprint or a free ride, not holding a target. */
  const sprinting = useRef<number | null>(null);
  const autoPause = useRef(new AutoPause());
  const [autoPaused, setAutoPaused] = useState(false);
  /** Ride second of the last auto-resume, while ERG eases back up to the target. */
  const easeFrom = useRef<number | null>(null);
  /** The workout ran to its end, so pedaling on doesn't restart it. */
  const finished = useRef(false);
  const ending = useRef(false);
  /** Start pedaling with a ride picked and it starts by itself (on unless turned off in Setup). */
  const [autoStartOn, setAutoStartOn] = useState(true);
  const autoStartOnRef = useRef(true);
  const autoStart = useRef(new AutoStart());
  /** Seconds until an auto-start, while you pedal before the ride. */
  const [startIn, setStartIn] = useState<number | null>(null);
  /** At the workout's end: how long to extend it by, and the watts for an ERG block (null: a default from the workout). */
  const [extendMinutes, setExtendMinutes] = useState(5);
  const [extendWatts, setExtendWatts] = useState<number | null>(null);
  /** What Extend adds: a free ride, an ERG hold or a workout block (remembered between rides). */
  const [extendKind, setExtendKind] = useState<ExtendKind>("erg");
  const [extendBlock, setExtendBlock] = useState(DEFAULT_BLOCK);
  /** Set by Extend: the ride resumes once the longer workout is in place. */
  const resumeAfterExtend = useRef(false);
  /** End was pressed: the ride is over, saved (when it can be) and the survey shows. */
  const [ended, setEnded] = useState(false);
  const playerBox = useRef<HTMLDivElement>(null);
  const endPanel = useRef<HTMLDivElement>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  // Adaptive workouts (an experiment): later reps eased (or, with a yes, made harder) by a factor each.
  const adaptExperiment = useExperiments().adaptive_workouts;
  /** This ride's switch, in the ride controls. */
  const [adaptOn, setAdaptOn] = useState(true);
  const [factors, setFactors] = useState<ReadonlyMap<number, number>>(() => new Map());
  /** The change on screen: an ease with Undo until `until` (ride seconds), or a bump to answer before its first rep. */
  const [adaptShown, setAdaptShown] = useState<{ change: Change; before: ReadonlyMap<number, number>; until: number; log: number } | null>(null);
  const adaptLog = useRef<Adaptation[]>([]);
  /** Reps already read, segments paused in, and whether the rider moved intensity since the last read. */
  const repsRead = useRef(new Set<number>());
  const pausedIn = useRef(new Set<number>());
  const steered = useRef(false);
  const bumpDeclined = useRef(false);
  const easeUndone = useRef(false);

  /** Free ride: no workout to follow, it runs until you end it. */
  const free = source === "free";
  /** Who has the trainer in a free ride: Lactic (ERG at watts you set) or another app (Zwift, Rouvy). */
  const [trainer, setTrainer] = useState<Trainer>(initialTrainer ?? "lactic");
  /** The rider picked the trainer themselves, so a training app opening doesn't change it. */
  const trainerPicked = useRef(!!initialTrainer);
  const trainerApp = useTrainingApp(free);
  /** A free ride with another app on the trainer: Lactic only reads and records. */
  const appTrainer = free && trainer === "app";
  const appTrainerRef = useRef(appTrainer);
  appTrainerRef.current = appTrainer;
  /** A free ride with Lactic on the trainer: one ERG target you move as you go, or ERG off and a grade. */
  const erg = free && !appTrainer;
  /** Whether a power meter alone can start it: not for free ERG or an FTP test, which need the trainer. */
  const startRide: StartRide = { appTrainer, erg, ftpTest: isRampTest(baseWorkout) || isTwentyMinuteTest(baseWorkout) };
  const startRideRef = useRef(startRide);
  startRideRef.current = startRide;
  /** Riding a virtual route: its grade on the trainer, or a workout's targets with the route for speed and the map. */
  const routeOn = routeExperiment && !appTrainer && (routeTab || (routeWorkout && !free));
  /** The trainer follows the route's grade (no workout). */
  const routeActive = routeOn && free;
  const routeActiveRef = useRef(routeActive);
  routeActiveRef.current = routeActive;
  const routes = useMemo<RouteChoice[]>(
    () => [
      ...eventCourses.map((c) => ({ id: `event:${c.id}`, name: c.name, kind: "event" as const, course: routeCourse(c.profile.hasElevation ? c.profile : { ...c.profile, grade: c.profile.grade.map(() => 0) }) })),
      ...savedRoutes.map((r) => ({ id: `saved:${r.id}`, name: r.name, kind: "saved" as const, drawn: r.drawn, course: routeCourse(r.profile.hasElevation ? r.profile : { ...r.profile, grade: r.profile.grade.map(() => 0) }) })),
      { id: "made-up:flat", name: "Flat", kind: "made-up" as const, course: routeCourse(generatedCourse("flat", 20000)) },
      { id: "made-up:rolling", name: "Rolling hills", kind: "made-up" as const, course: routeCourse(generatedCourse("rolling", 20000)) },
      { id: "made-up:climbing", name: "Steady climb", kind: "made-up" as const, course: routeCourse(generatedCourse("climbing", 10000)) },
    ],
    // By what the routes hold, not the arrays: the page loads its data again whenever anything
    // changes (a phone sync, Apple Health), and a new array mustn't restart the route's map mid-ride.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routesKey(eventCourses, savedRoutes)],
  );
  const route = routes.find((r) => r.id === routeId) ?? routes[0];
  const routeUnits = readUnits();
  const routePlan = useMemo(() => planRoute(route.course, pickedParts(route.course, routePick, routeUnits)), [route, routePick, routeUnits]);
  const routeLine = useMemo(() => routePath(routePlan), [routePlan]);
  const virtualCourse: VirtualCourse = routePlan.course;
  const open = free;
  const adapted = useMemo(() => applyFactors(baseWorkout, factors), [baseWorkout, factors]);
  const workout = useMemo(() => scaleWorkout(adapted, intensity / 100), [adapted, intensity]);
  /** The workout as saved with the ride: each interval at the intensity it was ridden at. */
  const asRidden = () => riddenWorkout(adapted, intensityChanges.current, elapsedRef.current + offset.current, intensity);
  const reps = useMemo(() => workReps(baseWorkout), [baseWorkout]);
  const adaptive = adaptExperiment && !open && !isRampTest(baseWorkout) && !isTwentyMinuteTest(baseWorkout) && adaptable(baseWorkout) && reps.length > 1;
  const duration = workoutDuration(workout);

  useEffect(() => setSupported(isWebBluetoothAvailable()), []);
  // Another app has the trainer: Lactic never writes to it, so nothing it does can fight that app.
  useEffect(() => {
    hub.setHandsOff(appTrainer);
    // Leaving the Ride page gives the trainer back, so nothing else finds it still hands off.
    return () => hub.setHandsOff(false);
  }, [hub, appTrainer]);
  useEffect(() => {
    // On unless turned off: clicking Start opens the overlay on top of other windows.
    setOverlayOnStart(readPref(OVERLAY_PREF) !== "0");
    // A free ride opens with ERG as the last one had it.
    if (free && readPref(FREE_ERG_PREF) === "0") {
      ergOnRef.current = false;
      setErgOn(false);
      ergChanges.current = [{ at: 0, watts: null }];
    }
    const size = Number(readPref(OVERLAY_SIZE_PREF));
    if (Number.isInteger(size) && size >= 0 && size < OVERLAY_SIZES.length) setOverlaySize(size);
    if (readPref(POWER_SOURCE_PREF) === "powerMeter") hub.setPowerSource("powerMeter");
    if (readPref(AUTO_START_PREF) === "0") {
      autoStartOnRef.current = false;
      setAutoStartOn(false);
    }
    const kind = readPref(EXTEND_KIND_PREF);
    if (EXTEND_KINDS.some((k) => k.kind === kind)) setExtendKind(kind as ExtendKind);
    const block = readPref(EXTEND_BLOCK_PREF);
    if (templateById(block)) setExtendBlock(block!);
    const savedGrade = readPref(SPRINT_GRADE_PREF);
    if (savedGrade !== null && Number.isFinite(Number(savedGrade))) {
      sprintGradeRef.current = clampGrade(Number(savedGrade));
      setSprintGrade(sprintGradeRef.current);
    }
  }, [hub]);

  /** Logs how a change on screen ended and clears it. */
  const settleAdapt = (outcome: Adaptation["outcome"]) => {
    if (!adaptShown) return;
    adaptLog.current[adaptShown.log] = { ...adaptLog.current[adaptShown.log], outcome };
    setAdaptShown(null);
  };

  // Once a second: an ease's Undo runs out, an unanswered bump lapses (keeping the plan), and a
  // finished rep is read once, a minute into its recovery.
  const checkAdapt = useRef((_position: number, _now: number) => {});
  checkAdapt.current = (position, now) => {
    if (adaptShown) {
      if (adaptShown.change.kind === "ease" && now >= adaptShown.until) settleAdapt("applied");
      else if (adaptShown.change.kind === "bump" && position >= adaptShown.until) {
        bumpDeclined.current = true;
        settleAdapt("declined");
      }
    }
    if (!adaptive || !adaptOn) return;
    for (const rep of reps) {
      if (repsRead.current.has(rep.index)) continue;
      const at = readAt(baseWorkout, rep);
      if (position < at) break;
      repsRead.current.add(rep.index);
      // Skipped past it, or read long ago: nothing to go on.
      if (position > at + 30) continue;
      const ride = { power: samples.current, heartRate: hrSamples.current, cadence: cadenceSamples.current, target: targetSamples.current, interval: intervalSamples.current };
      const reads = reps.filter((r) => r.index <= rep.index && sameKind(r, rep)).map((r) => readRep(ride, r, pausedIn.current)).filter((r) => r.seconds > 0);
      if (!reads.length || reads[reads.length - 1].index !== rep.index) continue;
      const change = judge({
        reps,
        rep,
        reads,
        position,
        factors,
        ergOn: ergOnRef.current,
        thresholdHr,
        riderSteered: steered.current,
        bumpDeclined: bumpDeclined.current,
        easeUndone: easeUndone.current,
      });
      steered.current = false;
      if (!change) continue;
      if (adaptShown) settleAdapt(adaptShown.change.kind === "ease" ? "applied" : "declined");
      const interval = (i: number) => i + 1;
      const log = adaptLog.current.push({ at: now, kind: change.kind, percent: change.percent, intervals: change.reps.map(interval), reasons: change.reasons, outcome: change.kind === "ease" ? "applied" : "declined" }) - 1;
      const first = reps.find((r) => r.index === change.reps[0])!;
      setAdaptShown({ change, before: factors, until: change.kind === "ease" ? now + UNDO_SECONDS : first.start, log });
      if (change.kind === "ease") setFactors(withFactor(factors, change.reps, change.factor));
    }
  };

  // The tick reads the latest values through a ref, so the timers below never need restarting.
  const tick = useRef(() => {});
  tick.current = () => {
    if (!clock.current.running) return;
    // Catch up to the wall clock: a throttled timer may have missed seconds.
    const now = clock.current.elapsed(Date.now());
    const { powerWatts, heartRate, cadenceRpm } = hub.getState();
    while (samples.current.length < now) {
      const at = samples.current.length + offset.current;
      if (routeOn) {
        const state = hub.getState();
        const secondAt = Date.now() - (now - samples.current.length - 1) * 1000;
        const freshPower = freshVirtualPower(powerWatts, state.powerReadAt, secondAt, Date.now());
        const before = routeRide.current;
        if (routeFreeRef.current) {
          // Past the finish on a free ride: a road at the grade you set, still counting distance.
          const settings = routeSettings(routeBike, weightKg ?? 75);
          const speed = virtualStep(virtual.current.speed, freshPower ?? 0, settings.riderKg, settings, { grade: gradeRef.current / 100 });
          routeRide.current = { ...before, distance: before.distance + speed, speed };
          virtual.current = { distance: routeRide.current.distance, speed };
          virtualSpeed.current.push(speed);
          virtualAltitude.current.push(routeElevation(routePlan, before));
          virtualPlaces.current.push({});
        } else {
          routeRide.current = advanceRoute(before, virtualCourse, routeSettings(routeBike, weightKg ?? 75), freshPower, routeFinish);
          const r = routeRide.current;
          virtual.current = { distance: r.distance, speed: r.speed };
          const second = samples.current.length;
          virtualSpeed.current.push(r.speed);
          virtualAltitude.current.push(routeElevation(routePlan, r));
          const place = pointAt(virtualCourse, r.position);
          virtualPlaces.current.push(place ? { lat: place[0], lng: place[1], t: second } : {});
          // A part ends: say so, and keep the trainer flat a moment before the next part's grade.
          const leg = legAt(routePlan, r.position).index;
          if (leg !== routeLeg.current.index && r.direction === 1 && leg === routeLeg.current.index + 1) {
            const msg = partDone(routePlan, routeLeg.current.index, second - routeLeg.current.since, routeUnits);
            routeLeg.current = { index: leg, since: second, flatUntil: second + 5 };
            if (msg) {
              setRouteToast(msg);
              window.setTimeout(() => setRouteToast((t) => (t === msg ? null : t)), 6000);
            }
          } else if (leg !== routeLeg.current.index) routeLeg.current = { index: leg, since: second, flatUntil: routeLeg.current.flatUntil };
          if (r.done && !before.done) setRouteDone(true);
        }
      } else {
        const speed = virtualStep(virtual.current.speed, powerWatts ?? 0, weightKg, ROAD_BIKE);
        virtual.current = { distance: virtual.current.distance + speed, speed };
      }
      samples.current.push(powerWatts ?? 0);
      hrSamples.current.push(heartRate ?? 0);
      cadenceSamples.current.push(Math.round(cadenceRpm ?? 0));
      targetSamples.current.push(routeActive ? null : erg ? (ergOnRef.current ? ergRef.current : null) : appTrainer ? null : targetWattsAt(workout, at, ftp));
      intervalSamples.current.push(open ? -1 : (intervalAt(workout, at)?.index ?? -1));
      trace.current.push([samples.current.length + offset.current, powerWatts ?? 0, heartRate ?? 0, Math.round(cadenceRpm ?? 0)]);
    }
    if (checkpointDue(samples.current.length, lastCheckpoint.current)) checkpoint();
    if (now !== elapsedRef.current) {
      elapsedRef.current = now;
      setElapsed(now);
    }
    const position = now + offset.current;
    checkAdapt.current(position, now);
    // Nothing to send while another app has the trainer.
    if (appTrainer) return;
    if (routeActive) {
      lastSentTarget.current = null;
      const r = routeRide.current;
      const road = r.done || samples.current.length < routeLeg.current.flatUntil ? 0 : smoothGrade(virtualCourse, r.position, r.direction);
      const next = routeFreeRef.current ? gradeRef.current : Math.min(GRADE_MAX, Math.max(GRADE_MIN, trainerGrade(road, feelRef.current, sentGrade.current)));
      if (hub.getState().connected.trainer && sprinting.current !== next) {
        sprinting.current = next;
        sentGrade.current = next;
        hub.setSimulationGrade(next).catch((e) => { if (sprinting.current === next) sprinting.current = null; setError(String(e)); });
      }
      return;
    }
    const planned = erg ? ergRef.current : targetWattsAt(workout, position, ftp);
    if (!erg && planned === null && position >= duration) {
      clock.current.pause(Date.now());
      finished.current = true;
      setRunning(false);
    }
    if (easeFrom.current !== null && now - easeFrom.current >= 10) easeFrom.current = null;
    // No trainer: the rider follows the targets by hand, so there's nothing to send. Everything goes
    // again once a trainer connects.
    if (!hub.getState().connected.trainer) {
      lastSentTarget.current = null;
      sprinting.current = null;
      return;
    }
    // A sprint or a free ride: off ERG and onto the road until it's over, then the next target goes
    // back as usual. Sprints ride the sprint grade, free rides the grade you set.
    const road = !ergOnRef.current || erg ? null : allOutAt(workout, position) ? sprintGradeRef.current : freeRideAt(workout, position) ? gradeRef.current : null;
    if (road !== null) {
      if (sprinting.current !== road) {
        sprinting.current = road;
        lastSentTarget.current = null;
        hub.setSimulationGrade(road).catch((e) => setError(String(e)));
      }
      return;
    }
    sprinting.current = null;
    const target = planned !== null && easeFrom.current !== null ? easeIn(planned, now - easeFrom.current) : planned;
    if (ergOnRef.current && target !== null && target !== lastSentTarget.current) {
      lastSentTarget.current = target;
      hub.setTargetPower(target).catch((e) => setError(String(e)));
    }
  };

  // Three tick sources, since Chrome throttles timers in a tab hidden behind other windows: this page's
  // timer, the overlay's timer (its window stays visible, so it isn't throttled), and every sensor
  // reading (Bluetooth notifications arrive several times a second regardless).
  useEffect(() => {
    if (!running) return;
    const run = () => tick.current();
    const timers = [window, pip.pip].filter((w): w is Window => w !== null).map((w) => [w, w.setInterval(run, 250)] as const);
    const unsubscribe = hub.subscribe(run);
    return () => {
      timers.forEach(([w, id]) => w.clearInterval(id));
      unsubscribe();
    };
  }, [running, pip.pip, hub]);

  // Warn before leaving with a ride that hasn't been saved.
  const unsaved = canSave && elapsed >= 60 && saveState !== "saved" && saveState !== "discarded";
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // No ⌘K coach drawer over the workout; the top bar's Coach button still opens it.
  useEffect(() => (running && !away ? holdCoachShortcut() : undefined), [running, away]);

  // No new-day refresh from the moment a ride starts until it's saved or thrown away, or ends with nothing to save.
  const over = saveState === "saved" || saveState === "discarded" || (ended && !(canSave && elapsed >= 60));
  const midRide = running || (elapsed > 0 && !over);
  useEffect(() => (midRide ? holdNewDayRefresh() : undefined), [midRide]);
  // The coach's app check reads the sensors from here, and only looks while a ride is under way.
  // The overlay saying it's saved still needs this screen, so on another one it stays until that closes.
  const overlaySaved = saveState === "saved" && !!pip.pip;
  useEffect(() => setLiveRide({ hub, riding: midRide || overlaySaved }), [hub, midRide, overlaySaved]);
  useEffect(() => () => setLiveRide(null), []);

  // Keep the screen awake mid-ride, and while the trainer's connected (a ride waiting for the first pedal stroke).
  useKeepAwake(midRide || !!state.connected.trainer);
  /** On a phone, a ride under way fills the screen; ⌄ tucks it away until the next ride or "Ride screen". */
  const [phoneHidden, setPhoneHidden] = useState(false);
  const phoneLive = isPhone() && (running || elapsed > 0) && (!ended || (canSave && !onFinished && elapsed >= 60 && saveState !== "discarded"));
  useEffect(() => {
    if (!running && elapsed === 0) setPhoneHidden(false);
  }, [running, elapsed]);

  /** The overlay was opened by going to another screen, so it goes again back on Ride. */
  const openedAway = useRef(false);
  const openOverlay = (focus = true) => {
    openedAway.current = !focus;
    const { width, height } = OVERLAY_SIZES[overlaySize];
    pip.open(width, height, focus).catch((e) => setError(`Couldn't open the overlay: ${String(e)}`));
  };

  // Off to another screen mid-ride: the overlay opens so the ride stays in view, and one opened this way
  // goes again back on Ride. Closing it on another screen (Back to Lactic) opens Ride.
  const overlayWasOpen = useRef(false);
  const overlayOpen = !!pip.pip;
  const followScreen = useRef((_moved: boolean) => {});
  followScreen.current = (moved) => {
    const closed = overlayWasOpen.current && !overlayOpen;
    overlayWasOpen.current = overlayOpen;
    if (away && midRide) {
      if (!ended && moved && !overlayOpen && pip.supported && !pip.needsClick) openOverlay(false);
      else if (closed) backToRide();
    } else if (!away && overlayOpen && openedAway.current) {
      openedAway.current = false;
      pip.close();
    }
  };
  const wasAway = useRef(away);
  useEffect(() => {
    const moved = wasAway.current !== away;
    wasAway.current = away;
    followScreen.current(moved);
  }, [away, overlayOpen]);

  // A step bigger or smaller, from the shrink and enlarge buttons in the overlay (the click there lets it resize itself).
  const resizeOverlay = (step: 1 | -1) => {
    const next = Math.min(OVERLAY_SIZES.length - 1, Math.max(0, overlaySize + step));
    setOverlaySize(next);
    writePref(OVERLAY_SIZE_PREF, String(next));
    const { width, height } = OVERLAY_SIZES[next];
    try {
      pip.pip?.resizeTo(width, height);
    } catch {}
  };

  /** A new ride on the route: back to its start, with Trainer feel from Settings. */
  const clearRoute = () => {
    virtual.current = { distance: 0, speed: 0 };
    routeRide.current = ROUTE_START;
    routeLeg.current = { index: 0, since: 0, flatUntil: 0 };
    sentGrade.current = null;
    virtualSpeed.current = [];
    virtualAltitude.current = [];
    virtualPlaces.current = [];
    setFeel(routeBike.feel);
    setRouteDone(false);
    setRouteFree(false);
    setRouteToast(null);
  };

  /** Starts the ride from the button, or by itself when you pedal (`auto`). */
  const start = (auto = false) => {
    autoStart.current.reset();
    setStartIn(null);
    if (elapsedRef.current === 0) {
      clearRoute();
      samples.current = [];
      hrSamples.current = [];
      cadenceSamples.current = [];
      targetSamples.current = [];
      intervalSamples.current = [];
      trace.current = [];
      offset.current = 0;
      lastSentTarget.current = null;
      ergChanges.current = [{ at: 0, watts: ergOnRef.current ? ergRef.current : null }];
      intensityChanges.current = [{ at: 0, percent: intensity }];
      startedAt.current = new Date().toISOString();
      lastCheckpoint.current = 0;
      setSaveState("idle");
      setConfirmDiscard(false);
      setNotice(null);
    }
    // In Chrome, opening the overlay needs the click that started the ride, so it happens here (and
    // can't when pedaling started it). The desktop app's overlay opens either way.
    if ((!auto || !pip.needsClick) && overlayOnStart && pip.supported && !pip.pip) openOverlay();
    resume();
  };

  const resume = () => {
    finished.current = false;
    // Sent again at the first tick, in case the trainer did something else while paused.
    sprinting.current = null;
    autoPause.current.reset();
    setAutoPaused(false);
    // ERG off: make sure the trainer is on the road, whatever it was doing before.
    if (!routeActive && !ergOnRef.current && hub.getState().connected.trainer) hub.setSimulationGrade(grade).catch((e) => setError(String(e)));
    clock.current.start(Date.now());
    // Mid-ride, ERG eases back up rather than starting at the full target.
    easeFrom.current = elapsedRef.current > 0 ? elapsedRef.current : null;
    if (elapsedRef.current === 0) countDemoRide("started", hub);
    setRunning(true);
    tick.current();
  };

  const pause = () => {
    tick.current();
    // At every pause, and so at the end too: kept until the rider saves or discards the ride, even if Lactic closes first.
    checkpoint();
    notePause();
    clock.current.pause(Date.now());
    autoPause.current.reset();
    setAutoPaused(false);
    setRunning(false);
  };

  /** Remembers the interval a pause came in, for adaptive workouts to count it as a sign of struggle. */
  const notePause = () => {
    const at = intervalAt(workout, elapsedRef.current + offset.current);
    if (at && elapsedRef.current > 0) pausedIn.current.add(at.index);
  };
  const notePauseRef = useRef(notePause);
  notePauseRef.current = notePause;

  const startRef = useRef(start);
  startRef.current = start;

  // Auto-start and auto-pause: watch every sensor reading, before the ride and while it's under way.
  useEffect(() => {
    const unsubscribe = hub.subscribe(() => {
      const { cadenceRpm, powerWatts, targetWatts, connected } = hub.getState();
      if (!startedAt.current) {
        // Pedaling doesn't start the ride while the fields are being customized.
        if (editingFieldsRef.current) {
          autoStart.current.reset();
          return setStartIn(null);
        }
        // The power meter starts a ride too, unless it needs the trainer.
        if (!autoStartOnRef.current || !canStartRide(startRideRef.current, connected)) return;
        const now = Date.now();
        if (autoStart.current.update(cadenceRpm, powerWatts, now)) startRef.current(true);
        else {
          const left = autoStart.current.countdown(now);
          setStartIn((was) => (was === left ? was : left));
        }
        return;
      }
      if (finished.current) return;
      const action = autoPause.current.update(clock.current.running, cadenceRpm, powerWatts, Date.now());
      if (action === "pause") {
        tick.current();
        notePauseRef.current();
        clock.current.pause(Date.now());
        setRunning(false);
        setAutoPaused(true);
        // Drop ERG now, so the first strokes back aren't against the full target.
        if (!routeActiveRef.current && ergOnRef.current && connected.trainer && targetWatts !== undefined) {
          const low = easeIn(targetWatts, 0);
          lastSentTarget.current = low;
          hub.setTargetPower(low).catch(() => undefined);
        }
      } else if (action === "resume") {
        clock.current.start(Date.now());
        easeFrom.current = clock.current.elapsed(Date.now());
        setRunning(true);
        setAutoPaused(false);
        tick.current();
      }
    });
    return () => void unsubscribe();
  }, [hub]);

  const reset = () => {
    // Reset asks first when the ride wasn't saved, so its copy goes too.
    if (startedAt.current) void clearCheckpoint(startedAt.current);
    clock.current.reset();
    setRunning(false);
    setElapsed(0);
    elapsedRef.current = 0;
    offset.current = 0;
    clearRoute();
    samples.current = [];
    hrSamples.current = [];
    cadenceSamples.current = [];
    targetSamples.current = [];
    intervalSamples.current = [];
    trace.current = [];
    lastSentTarget.current = null;
    sprinting.current = null;
    ergChanges.current = [{ at: 0, watts: ergOnRef.current ? ergRef.current : null }];
    intensityChanges.current = [];
    startedAt.current = null;
    autoStart.current.reset();
    setStartIn(null);
    setExtendWatts(null);
    resumeAfterExtend.current = false;
    autoPause.current.reset();
    setAutoPaused(false);
    easeFrom.current = null;
    finished.current = false;
    ending.current = false;
    setEnded(false);
    setSaveState("idle");
    setConfirmDiscard(false);
    lastCheckpoint.current = 0;
    setNotice(null);
    setSavedId(null);
    setSavedSession(null);
    setFelt(EMPTY_SURVEY);
    setRampResult(null);
    setTwentyResult(null);
    setKeptId(null);
    setFactors(new Map());
    setAdaptShown(null);
    adaptLog.current = [];
    repsRead.current = new Set();
    pausedIn.current = new Set();
    steered.current = false;
    bumpDeclined.current = false;
    easeUndone.current = false;
  };

  /** Loads a workout into the player (only before a ride starts: Ride now is locked after). */
  const ride = (next: RideSource, base?: Workout, savedId: string | null = null) => {
    // From a free ride with ERG off to a workout: workouts start on ERG.
    if (free && next !== "free" && !ergOnRef.current) setErgMode(true, false);
    setSource(next);
    if (base) setBaseWorkout(base);
    setCustomId(savedId);
    setEdited(false);
    setLoads((n) => n + 1);
    setIntensity(100);
    setAdaptOn(true);
    reset();
  };

  /** Today's plan or the suggested ride, loaded as the day's session. */
  const pickToday = (pick: TodayPick) => {
    const session = pick === "suggested" && suggested ? suggested.session : plan;
    if (!session) return;
    setTodayPick(pick);
    ride("planned", session.workout);
  };

  // Riding the suggested ride makes it the day's choice, as starting it from Today does.
  const lockedIn = useRef(false);
  useEffect(() => {
    if (lockedIn.current || elapsed === 0 || source !== "planned" || todayPick !== "suggested" || !suggested) return;
    lockedIn.current = true;
    // Loaded on demand: the browser test ride bundles this screen without the plan's actions.
    void import("../plan/actions")
      .then(({ chooseOption }) => chooseOption(suggested.id))
      .then((r) => {
        if (!r.ok) setError(`Couldn't make it today's ride: ${r.message}`);
      });
  }, [elapsed, source, todayPick, suggested]);

  /** The trainer refused or dropped something: worth saying beside the controls. */
  const trainerTrouble = /refused|rejected|dropped|lost/i.test(state.trainerStatus);

  const pickSource = (next: RideSource) => {
    if (next === "planned" && planned) ride(next, planned.workout);
    else if (next === "library") ride(next, librarySession(library, levels).workout);
    else if (next === "custom") {
      // My workouts opens on your saved ones, or on the starter library before you've saved any.
      if (saved.length) ride(next, saved[0].workout, saved[0].id);
      else pickStarter(libraryWorkout(starterId) ?? WORKOUT_LIBRARY.find((w) => w.category === "endurance") ?? WORKOUT_LIBRARY[0]);
    }
    else {
      // A free ride starts with ERG as the last one had it.
      setErgMode(readPref(FREE_ERG_PREF) !== "0", false);
      ride(next);
    }
  };

  /** Free ride's Trainer choice, before the ride starts: Lactic holds watts, or another app has it. */
  const pickTrainer = (next: Trainer) => {
    trainerPicked.current = true;
    setTrainer(next);
  };
  // Zwift (or Rouvy, MyWhoosh) is open before a free ride starts: unless you picked, it has the trainer.
  useEffect(() => {
    if (free && trainerApp && !trainerPicked.current && !startedAt.current) setTrainer("app");
  }, [free, trainerApp]);

  // Start with Zwift: Zwift (or Rouvy, MyWhoosh) opened while this page is up. A workout on the page
  // stays, with Lactic on the trainer and Zwift reading power alongside. On Free ride, that app takes
  // the trainer unless you picked. A ride under way carries on.
  const toAppStart = useRef(() => {});
  toAppStart.current = () => {
    if (startedAt.current || elapsedRef.current !== 0) return;
    if (free && !trainerPicked.current) setTrainer("app");
  };
  useEffect(() => {
    const on = () => toAppStart.current();
    window.addEventListener(APP_START_EVENT, on);
    return () => window.removeEventListener(APP_START_EVENT, on);
  }, []);

  const pickStarter = (entry: LibraryWorkout) => {
    setStarterId(entry.id);
    ride("starter", entry.workout);
  };

  /** Adds a workout to favorites or takes it off, at once on screen and then in the database. */
  const toggleFavorite = async (key: string, on: boolean) => {
    const flip = (add: boolean) =>
      setFavorites((current) => {
        const rest = [...current].filter((k) => k !== key);
        return new Set(add ? [key, ...rest] : rest);
      });
    flip(on);
    const result = await setFavorite(key, on);
    if (!result.ok) {
      flip(!on);
      setError(result.message);
    }
  };

  /** The workout just ridden, as a favorite key: the library workout or saved one it was, unless edited. */
  const ridden = (): string | null => {
    if (keptId) return customKey(keptId);
    if (edited) return source === "custom" && customId ? customKey(customId) : null;
    if (source === "starter" && starterId) return libraryKey(starterId);
    if (source === "planned" && planned?.library && !planned.edited) return libraryKey(planned.library);
    if (source === "planned" && planned?.custom && !planned.edited) return customKey(planned.custom);
    if (source === "custom" && customId) return customKey(customId);
    return null;
  };

  /** Favorites the ride's workout; one that isn't in the library or My workouts is saved to My workouts first. */
  const favoriteRidden = async () => {
    const key = ridden();
    if (key) return toggleFavorite(key, !favorites.has(key));
    const result = await saveCustomWorkout({ workout });
    if (!result.ok) return setError(result.message);
    setKeptId(result.id);
    await toggleFavorite(customKey(result.id), true);
  };

  const pickLibrary = (choice: LibraryChoice) => {
    setLibrary(choice);
    ride("library", librarySession(choice, levels).workout);
  };

  const removeCustom = async (entry: CustomWorkout) => {
    if (!window.confirm(`Delete “${entry.workout.name}” from My workouts?`)) return;
    const result = await deleteCustomWorkout(entry.id);
    if (!result.ok) setError(result.message);
    else if (entry.id === customId) setCustomId(null);
  };

  /** An edit from the workout editor: it applies to this ride, and mid-ride takes effect at once. */
  const editWorkout = (next: Workout) => {
    setBaseWorkout(next);
    setEdited(true);
  };

  /** Moves the free ERG target; mid-ride the change goes into the ride's target history. */
  const setErg = (watts: number) => {
    const target = clampErg(watts);
    ergRef.current = target;
    setErgWatts(target);
    if (!ergOnRef.current) return;
    ergChanges.current = elapsedRef.current > 0 ? addErgChange(ergChanges.current, elapsedRef.current, target) : [{ at: 0, watts: target }];
    if (running) tick.current();
  };

  const pickPowerSource = (next: PowerSource) => {
    hub.setPowerSource(next);
    writePref(POWER_SOURCE_PREF, next);
  };

  /** The ride so far, as saveAppRide takes it: what's saved at the end, and checkpointed on the way. */
  const recording = (started: string): RideCheckpoint => ({
    startedAt: started,
    // A free ride follows no workout, so it isn't named after the one loaded beside it.
    name: routeActive ? route.name : free ? FREE_RIDE_NAME : workout.name,
    watts: [...samples.current],
    heartRate: [...hrSamples.current],
    cadence: [...cadenceSamples.current],
    target: [...targetSamples.current],
    interval: [...intervalSamples.current],
    workout: open ? undefined : asRidden(),
    plannedWorkoutId: source === "planned" ? (resumedDay.current ?? plannedDay) : undefined,
    adaptations: [...adaptLog.current],
    appTrainer,
    ...(routeOn ? routeRecording() : {}),
    savedAt: new Date().toISOString(),
  });

  /** A route ride's speed, elevation and (on an imported course) positions, each second so far. */
  const routeRecording = () => ({
    virtualSpeed: [...virtualSpeed.current],
    virtualAltitude: [...virtualAltitude.current],
    virtualRoute: thinRoute(virtualPlaces.current) ?? undefined,
  });

  /** The Virtual route tab: the trainer follows the grade (a free ride Lactic holds), or a workout holds it. */
  const pickRoute = (withWorkout = routeWorkout) => {
    setRouteTab(true);
    setRouteWorkout(withWorkout);
    if (withWorkout) {
      if (free) pickSource(planned ? "planned" : "library");
      return;
    }
    trainerPicked.current = true;
    setTrainer("lactic");
    if (!free) {
      setErgMode(false, false);
      ride("free");
    }
  };
  // A route just shared into the app (or a link to one) opens on the Virtual route tab, picked.
  const openedRoute = useRef(false);
  useEffect(() => {
    if (openedRoute.current || !initialRoute || !routeExperiment || running || elapsed > 0) return;
    openedRoute.current = true;
    pickRoute(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens on a route
  }, [initialRoute, routeExperiment]);
  /** Another tab. A workout picked to ride on the route keeps it until Ride without the route. */
  const leaveRoute = (next: RideSource) => {
    setRouteTab(false);
    pickSource(next);
  };
  const changeRouteWorkout = () => {
    setRouteTab(false);
    setRouteWorkout(true);
    if (free) pickSource("library");
  };
  /** A course file opened on the Route tab: kept as one of the rider's routes (on every paired device) and picked. */
  const openRouteFile = (file: File) => {
    setAddingRoute(true);
    void file
      .arrayBuffer()
      .then((bytes) => saveRouteFile(file.name, base64Of(new Uint8Array(bytes))))
      .then((result) => {
        if (!result.ok) return setError(result.message);
        setRouteId(`saved:${result.id}`);
        setRoutePick(WHOLE_ROUTE);
      })
      .catch((err) => setError(`Couldn't open that course: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => setAddingRoute(false));
  };
  const removeSavedRoute = (id: string) => {
    const gone = savedRoutes.find((r) => r.id === id);
    if (routeId === `saved:${id}`) setRouteId(eventCourses[0] ? `event:${eventCourses[0].id}` : "made-up:rolling");
    void deleteRoute(id, gone?.name).then((r) => !r.ok && setError(r.message));
  };
  /** The finish card: end here, ride the road again, or turn around and ride it back. */
  const routeOnward = (how: "again" | "turn") => {
    routeRide.current = rideOn(routeRide.current, virtualCourse, how);
    routeLeg.current = { index: legAt(routePlan, routeRide.current.position).index, since: samples.current.length, flatUntil: samples.current.length + 5 };
    setRouteDone(false);
    setRouteFree(false);
  };
  /** The finish card's Free ride: the route's over, the ride isn't. Starts on the flat, − and + set the grade. */
  const routeFreeRide = () => {
    gradeRef.current = 0;
    setGrade(0);
    setRouteFree(true);
    setRouteDone(false);
  };
  const changeFeel = (delta: number) => setFeel((f) => Math.round(Math.min(FEEL_MAX, Math.max(FEEL_MIN, f + delta)) * 20) / 20);

  /**
   * Keeps a copy of the ride so far on this device, so a crash or quit doesn't lose it: the next
   * open offers it back (RecoverRide). Every 15 s of riding, at each pause and at the end.
   */
  const checkpoint = () => {
    const started = startedAt.current;
    if (!started || !canSave || onFinished || samples.current.length === 0) return;
    lastCheckpoint.current = samples.current.length;
    void writeCheckpoint(recording(started));
  };

  /**
   * Update and keep riding: writes down where the ride is, with its copy, for the restart into the
   * new version (src/updates/updates.ts). The next start opens this screen on it (`resumeFrom`).
   */
  const keepForRestart = useRef(async (): Promise<string | null> => null);
  keepForRestart.current = async () => {
    const started = startedAt.current;
    if (!started || !canSave || onFinished || ending.current || samples.current.length === 0) return null;
    tick.current();
    const resume: RideResume = {
      source,
      todayPick,
      baseWorkout,
      customId,
      starterId,
      edited,
      ftp,
      intensity,
      offset: offset.current,
      pausedByHand: !clock.current.running && !autoPause.current.paused,
      finished: finished.current,
      ergOn: ergOnRef.current,
      ergWatts: ergRef.current,
      grade: gradeRef.current,
      trainer,
      ergChanges: ergChanges.current,
      intensityChanges: intensityChanges.current,
      trace: trace.current,
      virtual: virtual.current,
      adaptOn,
      factors: [...factors],
      adaptLog: adaptLog.current,
      repsRead: [...repsRead.current],
      pausedIn: [...pausedIn.current],
      plannedDay: source === "planned" ? (resumedDay.current ?? plannedDay) : undefined,
      route: routeOn
        ? { tab: routeTab, withWorkout: routeWorkout, id: routeId, pick: routePick, finish: routeFinish, feel, ride: routeRide.current, leg: routeLeg.current, places: virtualPlaces.current }
        : undefined,
      overlay: !!pip.pip,
    };
    lastCheckpoint.current = samples.current.length;
    await writeCheckpoint(recording(started), resume);
    return started;
  };
  const keepable = canSave && !onFinished && midRide && !ended;
  useEffect(() => (keepable ? setRideKeeper(() => keepForRestart.current()) : undefined), [keepable]);

  /** Picked up after an update: its length, for the card that says so, until it's closed or resumed. */
  const [resumed, setResumed] = useState<number | null>(null);
  /** Puts a kept ride back exactly as it was, paused: pedaling (or Resume) carries on. */
  const restore = (c: RideCheckpoint, r: RideResume) => {
    const n = c.watts.length;
    setSource(r.source as RideSource);
    setTodayPick(r.todayPick === "suggested" ? "suggested" : "plan");
    setBaseWorkout(r.baseWorkout);
    setCustomId(r.customId);
    setStarterId(r.starterId);
    setEdited(r.edited);
    setFtp(r.ftp);
    setIntensity(r.intensity);
    setAdaptOn(r.adaptOn);
    setFactors(new Map(r.factors));
    ergOnRef.current = r.ergOn;
    setErgOn(r.ergOn);
    ergRef.current = r.ergWatts;
    setErgWatts(r.ergWatts);
    gradeRef.current = r.grade;
    setGrade(r.grade);
    trainerPicked.current = true;
    setTrainer(r.trainer === "app" ? "app" : "lactic");
    if (r.route) {
      const pick = r.route.pick as PartsPick | null;
      setRouteTab(r.route.tab);
      setRouteWorkout(r.route.withWorkout);
      setRouteId(r.route.id);
      setRoutePick(pick && typeof pick === "object" && typeof pick.whole === "boolean" ? pick : WHOLE_ROUTE);
      setRouteFinish(r.route.finish);
      setFeel(r.route.feel);
      setRouteDone(r.route.ride.done);
      routeRide.current = r.route.ride;
      routeLeg.current = r.route.leg;
      virtualPlaces.current = r.route.places.slice(0, n);
    }
    virtual.current = r.virtual;
    virtualSpeed.current = c.virtualSpeed ? [...c.virtualSpeed] : [];
    virtualAltitude.current = c.virtualAltitude ? [...c.virtualAltitude] : [];
    samples.current = [...c.watts];
    hrSamples.current = [...c.heartRate];
    cadenceSamples.current = [...c.cadence];
    targetSamples.current = [...c.target];
    intervalSamples.current = [...c.interval];
    trace.current = r.trace;
    offset.current = r.offset;
    ergChanges.current = r.ergChanges.length ? r.ergChanges : [{ at: 0, watts: r.ergOn ? r.ergWatts : null }];
    intensityChanges.current = r.intensityChanges;
    adaptLog.current = r.adaptLog;
    repsRead.current = new Set(r.repsRead);
    pausedIn.current = new Set(r.pausedIn);
    resumedDay.current = r.plannedDay;
    startedAt.current = c.startedAt;
    lastCheckpoint.current = n;
    lastSentTarget.current = null;
    sprinting.current = null;
    // The clock stands at the ride's length, paused: the restart is a pause like any other.
    const now = Date.now();
    clock.current.reset();
    clock.current.start(now - n * 1000);
    clock.current.pause(now);
    elapsedRef.current = n;
    setElapsed(n);
    finished.current = r.finished;
    autoStart.current.reset();
    setStartIn(null);
    autoPause.current.reset();
    // Riding (or auto-paused) when it restarted: pedaling picks it up. Paused by hand: only Resume does.
    if (!r.pausedByHand && !r.finished) autoPause.current.paused = true;
    setAutoPaused(autoPause.current.paused);
    setRunning(false);
    setSaveState("idle");
    setResumed(n);
    if (r.overlay && pip.supported && !pip.needsClick && !pip.pip) openOverlay();
  };
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const restoring = useRef(false);
  useEffect(() => {
    if (!resumeFrom || restoring.current) return;
    restoring.current = true;
    void checkpointFor(resumeFrom)
      .then((kept) => {
        if (kept?.resume) restoreRef.current(kept.checkpoint, kept.resume);
        else setError("Couldn't pick the ride up after the update. It's offered as an Unfinished ride next time Lactic opens.");
      })
      .catch((e: unknown) => setError(`Couldn't pick the ride up after the update: ${String(e)}`));
  }, [resumeFrom]);
  // A ride picked up off ERG: the trainer goes back on the road once it's connected (ERG targets go at the first tick).
  const roadAgain = resumed !== null && !ergOn && !routeActive && !appTrainer && !!state.connected.trainer;
  useEffect(() => {
    if (roadAgain) hub.setSimulationGrade(gradeRef.current).catch(() => undefined);
  }, [roadAgain, hub]);
  // The card goes once the ride is under way again.
  useEffect(() => {
    if (running) setResumed(null);
  }, [running]);

  const save = async () => {
    const started = startedAt.current;
    if (!started) return;
    const ride = recording(started);
    const session = endSession();
    setSaveState("saving");
    setConfirmDiscard(false);
    const result = await saveAppRide(ride);
    // How it felt, when answered beside Save ride: saved with it.
    const answers = surveyAnswers(feltNow.current);
    const feedback = result.ok && answers ? await saveRideFeedback({ appStartedAt: started, ...answers, session }) : null;
    setSaveState(result.ok ? "saved" : "idle");
    if (result.ok) {
      void clearCheckpoint(started);
      // The result says it's saved; only what else there is to know is said beside it.
      const more = result.message === "Ride saved." ? "" : result.message;
      setNotice(feedback && !feedback.ok ? `${more} Couldn't save how it felt: ${feedback.message}`.trim() : more || null);
      if (feedback && !feedback.ok) setFelt(EMPTY_SURVEY);
      setRampResult(isRampTest(workout) && !edited ? rampTestFtp(samples.current) : null);
      setTwentyResult(isTwentyMinuteTest(workout) && !edited ? twentyMinuteTestFtp(samples.current) : null);
      setSavedId(result.rideId ?? null);
      setSavedSession(session);
      // Asked once: saved without an answer, Today doesn't ask again. It can still be added from the result.
      if (!answers && result.rideId) skipRide(result.rideId);
    } else setError(result.message);
  };

  /** A library workout at full intensity can move its zone's level, so the survey says which; a planned one is moved through its plan day. */
  const endSession = () => {
    const starter = source === "starter" ? libraryWorkout(starterId) : null;
    const libraryRide = intensity !== 100 || edited ? null : source === "library" ? librarySession(library, levels) : starter ? starterSession(starter) : null;
    return libraryRide && { zone: libraryRide.zone, level: libraryRide.level, duration: libraryRide.duration, stress: libraryRide.stress };
  };

  /** Throws the ended ride away, and its copy with it. The page stays as it is until New ride. */
  const discard = () => {
    if (startedAt.current) void clearCheckpoint(startedAt.current);
    setSaveState("discarded");
    setNotice("Ride discarded.");
  };

  /** Imports a .zwo, .erg or .mrc file into My workouts (signed in) and loads it. */
  const importZwo = async (picked: File) => {
    let workout: Workout;
    try {
      workout = workoutFromFile(await picked.text(), picked.name, ftp);
    } catch (e) {
      setError(`Couldn't read that workout: ${String(e)}`);
      return;
    }
    if (!canSave) return ride("custom", workout, null);
    setImporting(true);
    const result = await saveCustomWorkout({ workout });
    setImporting(false);
    if (!result.ok) setError(result.message);
    ride("custom", workout, result.ok ? result.id : null);
  };

  const toggleAutoStart = (on: boolean) => {
    autoStartOnRef.current = on;
    setAutoStartOn(on);
    autoStart.current.reset();
    setStartIn(null);
    writePref(AUTO_START_PREF, on ? "1" : "0");
  };

  /** Adds a block or a free ride after the workout's end and rides on into it. */
  const extend = () => {
    setBaseWorkout((b) => extendWorkout(b, extension, ftp, intensity / 100));
    resumeAfterExtend.current = true;
  };
  // After Extend, resume once the longer workout is in place, so the tick doesn't finish it again.
  useEffect(() => {
    if (!resumeAfterExtend.current) return;
    resumeAfterExtend.current = false;
    resume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseWorkout]);

  /**
   * Ends the ride: stops the clock, lets the trainer go, closes the overlay and saves, then brings
   * the page and its survey into view.
   */
  const end = () => {
    if (ending.current) return;
    ending.current = true;
    // On a phone the end is full screen too, also for a ride screen that was tucked away.
    setPhoneHidden(false);
    pause();
    finished.current = true;
    setEnded(true);
    resumeAfterExtend.current = false;
    lastSentTarget.current = null;
    sprinting.current = null;
    // Nothing to hold any more: a flat road, so you can spin down.
    if (!appTrainer && hub.getState().connected.trainer) hub.setSimulationGrade(0).catch(() => undefined);
    // A ride worth keeping asks Save or Discard in the overlay too, so it stays open till then;
    // otherwise it shuts and Lactic comes forward.
    if (!(pip.pip && canSave && !onFinished && elapsedRef.current >= 60)) {
      if (away && elapsedRef.current >= 60) backToRide();
      pip.close();
      window.focus();
    }
    if (elapsedRef.current >= 60) {
      countDemoRide("finished", hub);
      noteDemoRide({ ftp, watts: [...samples.current], rampTest: isRampTest(workout) && !edited, twentyMinuteTest: isTwentyMinuteTest(workout) && !edited, hub });
    }
    if (onFinished) {
      if (startedAt.current && samples.current.length)
        onFinished({ name: workout.name, startedAt: startedAt.current, ftp, watts: [...samples.current], heartRate: [...hrSamples.current], cadence: [...cadenceSamples.current], rampTest: isRampTest(workout) && !edited, twentyMinuteTest: isTwentyMinuteTest(workout) && !edited, workout: asRidden(), trace: [...trace.current] });
      return;
    }
    window.setTimeout(() => endPanel.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  // Thrown away, the overlay's done. Saved, it says so and closes by itself (or on Done); Lactic
  // only comes forward for See the ride.
  useEffect(() => {
    if (ended && pip.pip && saveState === "discarded") pip.close();
  }, [ended, saveState, pip]);

  /** See the ride was pressed on another screen: the overlay goes once Ride is up. */
  const seeRide = useRef(false);
  useEffect(() => {
    if (away || !seeRide.current) return;
    seeRide.current = false;
    pip.back();
  }, [away, pip]);

  const toggleOverlayOnStart = (on: boolean) => {
    setOverlayOnStart(on);
    writePref(OVERLAY_PREF, on ? "1" : "0");
  };

  const position = elapsed + offset.current;
  const endTotals = ended ? rideTotals(samples.current, hrSamples.current, cadenceSamples.current, ftp) : { power: null, heartRate: null, cadence: null, tss: null };
  const shown = erg ? ergWorkout(ergChanges.current, position, ftp, ERG_AHEAD) : appTrainer ? appRideWorkout(position) : workout;
  const current = open ? null : intervalAt(workout, position);
  const allOut = !open && allOutAt(workout, position);
  const freeRide = !open && freeRideAt(workout, position);
  const workoutDone = !open && !running && elapsed > 0 && position >= duration;
  const extendWattsShown = extendWatts ?? defaultExtendWatts(baseWorkout, ftp, intensity / 100);
  const blockTemplate = templateById(extendBlock) ?? BLOCKS[0];
  const extension: Extension =
    extendKind === "erg"
      ? { kind: "erg", watts: extendWattsShown, minutes: extendMinutes }
      : extendKind === "freeRide"
        ? { kind: "freeRide", minutes: extendMinutes }
        : { kind: "block", template: blockTemplate.id, level: levels[blockTemplate.zone], minutes: extendMinutes };
  /** An ERG hold added at the end is under way: − and + move its watts. */
  const holding = current?.segment.kind === "steady" && !!current.segment.hold;
  const all = open ? [] : intervals(workout);
  /** The change on screen in watts: the first changed rep, after and before. */
  const adaptNotice = (): AdaptNotice | null => {
    if (!adaptShown || ended) return null;
    const { change, before, until } = adaptShown;
    const first = change.reps[0];
    const seg = baseWorkout.segments[first];
    if (!seg || seg.kind !== "steady") return null;
    const watts = (f: number) => Math.round(seg.target * f * (intensity / 100) * ftp);
    const was = watts(before.get(first) ?? 1);
    return {
      kind: change.kind,
      percent: change.percent,
      watts: watts(change.factor),
      was,
      reps: change.reps.length,
      reasons: change.reasons,
      undoIn: change.kind === "ease" ? Math.max(0, until - elapsed) : null,
    };
  };
  const recent = samples.current.slice(-3);
  const routeShown = routeOn && (elapsed > 0 || running) ? routeLive(route.name, routePlan, routeRide.current, routeUnits) : null;
  const shownPages = pagesOf(fieldSets, free ? "free" : "workout");
  // A route ride adds its speed and distance unless a page already has them.
  const ridePages = routeOn ? withRouteFields(shownPages) : shownPages;
  // A free ride shows its own pages on the overlay too: there, the overlay is what you ride by.
  // On a route the overlay reads like a head unit: Grade and To the top up front when the trainer
  // follows the road, in place of ride totals during a workout on a route.
  const overlayPages = routeActive
    ? withHeadUnitFields(shownPages)
    : free
      ? ridePages
      : routeOn
        ? withRouteFields(withRouteFields(pagesOf(fieldSets, "overlay"), HEAD_UNIT_FIELDS))
        : pagesOf(fieldSets, "overlay");
  const baseRefs = phoneSets ? [...allFields(fieldSets), ...allFields(phoneSets)] : allFields(fieldSets);
  const fieldRefs = routeOn ? [...baseRefs, { metric: "virtual.speed" }, { metric: "virtual.distance" }, ...HEAD_UNIT_FIELDS.map((metric) => ({ metric }))] : baseRefs;
  const fieldInputs: FieldInputs = {
    streams: { power: samples.current, heartRate: hrSamples.current, cadence: cadenceSamples.current, interval: intervalSamples.current },
    ftp,
    weightKg,
    thresholdHr,
    power: state.powerWatts,
    heartRate: state.heartRate,
    cadence: state.cadenceRpm === undefined ? undefined : Math.round(state.cadenceRpm),
    interval: current?.index ?? null,
    toGo: open ? null : Math.max(0, duration - position),
    elapsed,
    units: readUnits(),
    virtualSpeed: virtual.current.speed,
    virtualDistance: virtual.current.distance,
    route: routeShown ? routeNumbers(routeShown) : null,
  };
  // Plugin fields run in their sandbox once a ride second; the ride never waits on them.
  const pluginValues = usePluginFields(
    plugins,
    fieldRefs.flatMap((r) => ("metric" in r ? [r.metric] : [])),
    {
      ...liveNumbers(fieldInputs),
      "power.target": erg ? (ergOn ? ergWatts : null) : allOut || appTrainer ? null : targetWattsAt(workout, position, ftp),
      "interval.left": current && !open ? Math.max(0, current.end - position) : null,
    },
    elapsed,
    running,
    // Picks made on the phone count too; the computer's own win where both set one.
    { ...phoneSets?.options, ...fieldSets.options },
  );
  const fieldValues = { ...showFields(fieldRefs, fieldInputs, metrics), ...pluginValues };
  const canStart = canStartRide(startRide, state.connected);
  const data: PlayerData = {
    felt,
    keep: !ended || !canSave || elapsed < 60 ? null : saveState === "idle" ? "ask" : saveState,
    workout: routeActive ? { ...shown, name: route.name } : shown,
    // The chart: what was ridden at the intensity then, what's ahead at the intensity now.
    profile: erg || appTrainer ? undefined : riddenProfile(adapted, intensityChanges.current, position, intensity),
    ftp,
    position,
    duration: open ? workoutDuration(shown) : duration,
    current,
    upcoming: current ? all.slice(current.index + 1, current.index + 1 + UPCOMING) : [],
    intervalCount: all.length,
    targetWatts: routeActive ? null : erg ? (ergOn ? ergWatts : null) : allOut || appTrainer ? null : targetWattsAt(workout, position, ftp),
    power: state.powerWatts,
    heartRate: state.heartRate,
    cadence: state.cadenceRpm === undefined ? undefined : Math.round(state.cadenceRpm),
    trace: trace.current,
    running,
    elapsed,
    intensity,
    erg: erg && !routeActive ? { watts: ergWatts } : null,
    appTrainer,
    virtualRoute: routeActive,
    routeEnd: routeDone && !ended && routeActive ? { name: route.name, distance: miles(routeRide.current.distance, routeUnits) } : null,
    feel: routeActive && !routeFree ? feel : null,
    afterRoute: routeActive && routeFree,
    route: routeShown ?? undefined,
    routePath: routeShown ? routeLine : null,
    trainerApp,
    autoPaused,
    ergOn: !appTrainer && ergOn,
    noTrainer: !appTrainer && !state.connected.trainer,
    grade,
    allOut,
    sprintGrade: allOut && ergOn ? sprintGrade : null,
    freeRide,
    finished: workoutDone && !ended,
    ended,
    totals: rideTotals(samples.current, hrSamples.current, cadenceSamples.current, ftp),
    startIn: autoStartOn && elapsed === 0 && canStart ? startIn : null,
    autoStart: autoStartOn && elapsed === 0 && canStart,
    extend: { kind: extendKind, minutes: extensionMinutes(extension), watts: extendWattsShown, block: blockTemplate.name },
    holding,
    powerAverage: running && recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : undefined,
    adaptive: adaptive && !ended ? { on: adaptOn } : null,
    adapt: adaptNotice(),
    fields: { pages: ridePages, overlay: overlayPages, page: fieldPage, values: fieldValues },
  };
  // Heart rate from the Apple Watch, when picked: started with the ride, through the iPhone.
  useWatchHeart(hub, data, setError);

  /**
   * Turns ERG on (the target goes back to the trainer at the next tick) or off (a road at the grade).
   * In a free ride the choice is kept for the next one, unless `remember` is false.
   */
  const setErgMode = (on: boolean, remember = true) => {
    if (routeActive && remember) return;
    ergOnRef.current = on;
    setErgOn(on);
    if (erg && remember) {
      writePref(FREE_ERG_PREF, on ? "1" : "0");
      const watts = on ? ergRef.current : null;
      ergChanges.current = elapsedRef.current > 0 ? addErgChange(ergChanges.current, elapsedRef.current, watts) : [{ at: 0, watts }];
    }
    lastSentTarget.current = null;
    sprinting.current = null;
    if (!state.connected.trainer) return;
    if (!on) hub.setSimulationGrade(grade).catch((e) => setError(String(e)));
    else if (running) tick.current();
    else if (allOut) hub.setSimulationGrade(sprintGradeRef.current).catch((e) => setError(String(e)));
    else if (freeRide) hub.setSimulationGrade(gradeRef.current).catch((e) => setError(String(e)));
    else if (erg) hub.setTargetPower(ergRef.current).catch((e) => setError(String(e)));
    else {
      const target = targetWattsAt(workout, position, ftp);
      if (target !== null) hub.setTargetPower(target).catch((e) => setError(String(e)));
    }
  };

  const changeGrade = (delta: number) => {
    if (routeActive && !routeFree) return;
    // In a sprint with ERG on, this is the sprint grade, kept for every sprint after.
    if (ergOnRef.current && allOut) {
      const next = clampGrade(sprintGradeRef.current + delta);
      sprintGradeRef.current = next;
      setSprintGrade(next);
      writePref(SPRINT_GRADE_PREF, String(next));
      if (state.connected.trainer) hub.setSimulationGrade(next).catch((e) => setError(String(e)));
      sprinting.current = next;
      return;
    }
    const next = clampGrade(grade + delta);
    gradeRef.current = next;
    setGrade(next);
    // ERG off, or a free ride in the workout: the trainer is on the road, so the new grade goes now.
    if ((!ergOnRef.current || freeRide) && state.connected.trainer) {
      hub.setSimulationGrade(next).catch((e) => setError(String(e)));
      if (freeRide) sprinting.current = next;
    }
  };

  /** Moves the workout position; the ride clock keeps counting real time. */
  const jump = (to: number) => {
    offset.current += to - position;
    // Show the new interval now rather than at the next second.
    rerender();
    setNotice(null);
    tick.current();
  };

  /** Pages to step through: the ride's or the overlay's, whichever has more (each view wraps to its own). */
  const pageCount = Math.max(ridePages.length, data.fields.overlay.length);
  const stepPage = (step: unknown) => {
    if (step !== 1 && step !== -1) return;
    setFieldPage((p) => (p + step + pageCount) % pageCount);
  };
  // ← and → change page, unless typing somewhere or editing the fields. The overlay listens in its own window.
  usePageKeys(typeof window === "undefined" ? null : window, pageCount > 1 && !editingFields && !away ? stepPage : undefined);

  const controls: PlayerControls = {
    canPlay: canStart || (appTrainer && (!!state.connected.heartRate || state.heartSource === "watch")),
    playNeeds: startNeeds(startRide),
    onPage: stepPage,
    onPlayPause: () => (running ? pause() : start()),
    onExtend: extend,
    onEnd: end,
    onFelt: (difficulty, rpe) => {
      if (!ended || saveState !== "idle") return;
      if (difficulty !== null && !DIFFICULTIES.includes(difficulty)) return;
      setFelt({ ...feltNow.current, difficulty, rpe: typeof rpe === "number" && rpe >= 1 && rpe <= 10 ? Math.round(rpe) : null });
    },
    onNote: (note) => setFelt({ ...feltNow.current, note }),
    onSave: () => {
      if (ended && saveState === "idle") void save();
    },
    onSeeRide: () => {
      if (!away) return pip.back();
      // The overlay keeps this screen, and the ride on it, until Ride is open again.
      seeRide.current = true;
      backToRide();
    },
    onDone: () => pip.close(),
    onDiscard: discard,
    onRouteAgain: () => routeOnward("again"),
    onRouteTurn: () => routeOnward("turn"),
    onRouteFree: routeFreeRide,
    onFeel: changeFeel,
    onExtendMinutes: (minutes) => setExtendMinutes(clampMinutes(minutes)),
    onExtendKind: (kind) => {
      setExtendKind(kind);
      writePref(EXTEND_KIND_PREF, kind);
    },
    onExtendBlock: (step) => {
      const at = BLOCKS.findIndex((t) => t.id === blockTemplate.id);
      const next = BLOCKS[(at + step + BLOCKS.length) % BLOCKS.length];
      setExtendBlock(next.id);
      writePref(EXTEND_BLOCK_PREF, next.id);
    },
    onHold: (delta) => {
      if (!current || !holding || ftp <= 0) return;
      const watts = clampErg((data.targetWatts ?? extendWattsShown) + delta * ERG_STEP);
      const index = current.index;
      setBaseWorkout((b) => ({
        ...b,
        segments: b.segments.map((seg, i) => (i === index && seg.kind === "steady" ? { ...seg, target: watts / ftp / (intensity / 100) } : seg)),
      }));
    },
    onExtendWatts: (watts) => setExtendWatts(clampErg(watts)),
    onSkip: () => {
      if (!current) return;
      jump(current.end);
    },
    // The previous interval's start, or this one's when it's the first. After the end, the last.
    onBack: () => {
      const back = current ? (all[current.index - 1] ?? current) : all[all.length - 1];
      if (back) jump(back.start);
    },
    // Targets change at once; the tick sends the new ERG target. The rider's steering, so adaptive keeps its hands off for now.
    onIntensity: (delta) => {
      steered.current = true;
      const next = Math.min(150, Math.max(50, intensity + delta));
      setIntensity(next);
      // From here on the workout is ridden at the new intensity; what came before keeps its own.
      if (elapsedRef.current > 0) intensityChanges.current = addIntensityChange(intensityChanges.current, elapsedRef.current + offset.current, next);
    },
    onAdaptUndo: () => {
      if (!adaptShown || adaptShown.change.kind !== "ease") return;
      setFactors(adaptShown.before);
      easeUndone.current = true;
      settleAdapt("undone");
    },
    onAdaptYes: () => {
      if (!adaptShown || adaptShown.change.kind !== "bump") return;
      setFactors(withFactor(adaptShown.before, adaptShown.change.reps, adaptShown.change.factor));
      settleAdapt("accepted");
    },
    onAdaptNo: () => {
      if (!adaptShown || adaptShown.change.kind !== "bump") return;
      bumpDeclined.current = true;
      settleAdapt("declined");
    },
    onAdaptive: (on) => {
      setAdaptOn(on);
      // Off puts every rep back as planned, and drops a question on screen.
      if (!on) {
        if (adaptShown) settleAdapt(adaptShown.change.kind === "ease" ? "undone" : "declined");
        setFactors(new Map());
      }
    },
    onErg: setErg,
    onErgMode: setErgMode,
    onGrade: changeGrade,
  };
  useEffect(() => {
    if (running) tick.current();
  }, [intensity, ftp, running, baseWorkout, factors]);

  const endedName = routeActive ? route.name : free ? FREE_RIDE_NAME : workout.name;
  /** Done with the ride that's over: Ride is ready for the next one. */
  const newRide = () => {
    reset();
    window.scrollTo(0, 0);
  };
  /** The saved ride, where Save was: on the page, or full screen on a phone. */
  const resultCard = (done: React.ReactNode) => (
    <div className="space-y-4">
      {(notice || !savedId) && <p className="text-[15px] text-muted">{notice ?? "Ride saved."}</p>}
      {savedId && (
        <RideResult
          rideId={savedId}
          felt={surveyAnswers(felt)}
          session={savedSession}
          onFelt={setFelt}
          done={done}
          actions={
            !erg && (
              <FavoriteButton
                on={(() => {
                  const key = ridden();
                  return key !== null && favorites.has(key);
                })()}
                name={workout.name}
                label={ridden() ? "Favorite" : "Save and favorite"}
                onToggle={favoriteRidden}
              />
            )
          }
        />
      )}
      {rampResult && <RampTestResult test="ramp" result={{ watts: rampResult.watts, best: rampResult.bestMinute }} current={initialFtp ?? ftp} guess={ftpGuess} onSet={setFtp} />}
      {twentyResult && <RampTestResult test="twentyMinute" result={twentyResult} current={initialFtp ?? ftp} guess={ftpGuess} onSet={setFtp} />}
    </div>
  );

  return (
    // The ride page is an instrument beside Zwift, so it's dark whatever the system setting.
    <div className="min-h-screen">
      {header ?? <Nav current="/ride" />}
      <Page>
        <h1 className="sr-only">Ride</h1>
        {!supported && <Notice>This browser has no Web Bluetooth. Open the Lactic app to ride with your trainer.</Notice>}
        {error && <Notice tone="negative">{error}</Notice>}

        <div data-tour="ride-gear">
          <SensorPanel hub={hub} state={state} supported={supported} onError={setError} appTrainer={appTrainer} extra={keepable && <UpdatePill />} />
        </div>
        <DemoGear hub={hub} state={state} ftp={ftp} onFtp={setFtp} riding={elapsed > 0 && !ended} />

        {elapsed === 0 && !trial && (
          <div data-tour="ride-pick">
            <RideNow
              ftp={ftp}
              source={source}
              trainer={trainer}
              trainerApp={trainerApp}
              onTrainer={pickTrainer}
              planned={plan}
              plannedLabel={plannedLabel}
              suggested={suggested}
              todayPick={todayPick}
              onTodayPick={pickToday}
              library={library}
              levels={levels}
              saved={saved}
              customId={customId}
              starterId={starterId}
              favorites={favorites}
              canSave={canSave}
              importing={importing}
              onSource={pickSource}
              onLibrary={pickLibrary}
              onCustom={(entry) => ride("custom", entry.workout, entry.id)}
              onStarter={pickStarter}
              onFavorite={toggleFavorite}
              onNew={() => {
                ride("custom", blankWorkout(), null);
                setEditorOpen(true);
              }}
              onDelete={removeCustom}
              onFile={importZwo}
              route={
                routeExperiment
                  ? {
                      on: routeTab,
                      onTab: () => pickRoute(),
                      onLeave: leaveRoute,
                      note:
                        routeOn && !routeTab ? (
                          <p className="text-sm text-muted">
                            On a virtual route: <span className="text-ink">{route.name}</span> · {miles(routePlan.meters, routeUnits)} ·{" "}
                            <button type="button" className="text-accent underline-offset-4 hover:underline" onClick={() => setRouteWorkout(false)}>
                              Ride without the route
                            </button>
                          </p>
                        ) : null,
                      picker: (
                        <RoutePicker
                          routes={routes}
                          routeId={route.id}
                          onRoute={(id) => {
                            setRouteId(id);
                            setRoutePick(WHOLE_ROUTE);
                          }}
                          onFile={openRouteFile}
                          adding={addingRoute}
                          onRemove={removeSavedRoute}
                          pick={routePick}
                          onPick={setRoutePick}
                          finish={routeFinish}
                          onFinish={setRouteFinish}
                          withWorkout={routeWorkout}
                          onWithWorkout={(on) => pickRoute(on)}
                          workoutName={free ? (plan?.workout.name ?? librarySession(library, levels).workout.name) : baseWorkout.name}
                          onChangeWorkout={changeRouteWorkout}
                          weightKg={weightKg}
                          feel={routeBike.feel}
                          units={routeUnits}
                        />
                      ),
                    }
                  : undefined
              }
            />
          </div>
        )}

        {routeOn && (elapsed > 0 || running) && !ended && !trial && (
          <RouteCard
            live={routeShown ?? routeLive(route.name, routePlan, routeRide.current, routeUnits)}
            source={route.course}
            plan={routePlan}
            ride={routeRide.current}
            hasMap={!!route.course.lat?.length}
            feel={routeActive && !routeFree ? feel : null}
            onFeel={changeFeel}
            free={routeActive && routeFree ? { grade, onGrade: changeGrade } : null}
            toast={routeToast}
            complete={
              routeDone && !ended && routeActive
                ? {
                    name: route.name,
                    distance: miles(routeRide.current.distance, routeUnits),
                    elapsed,
                    onEnd: end,
                    onAgain: () => routeOnward("again"),
                    onTurn: () => routeOnward("turn"),
                    onFree: routeFreeRide,
                  }
                : null
            }
          />
        )}

        {ended && !trial && !(phoneLive && !phoneHidden) && (
          <div ref={endPanel} className="scroll-mt-4">
            <Panel title={saveState === "saved" ? endedName : "Ride ended"} meta={<span className="num">{formatTime(elapsed)}</span>}>
              <div className="space-y-4">
                {canSave && elapsed >= 60 && (saveState === "idle" || saveState === "saving") ? (
                  <>
                    <RideNumbers
                      items={[
                        { label: "Avg power", value: endTotals.power === null ? null : String(endTotals.power), unit: "W" },
                        { label: "Avg HR", value: endTotals.heartRate === null ? null : String(endTotals.heartRate), unit: "bpm" },
                        { label: "Stress", value: endTotals.tss === null ? null : String(endTotals.tss) },
                      ]}
                    />
                    <p className="text-sm font-medium">How did it feel?</p>
                    <SurveyFields value={felt} onChange={setFelt} disabled={saveState === "saving"} />
                    <KeepOrDiscard saving={saveState === "saving"} onSave={() => void save()} onDiscard={discard} stacked={isPhone()} />
                  </>
                ) : (
                  <>
                    {saveState === "saved" ? (
                      resultCard(
                        savedId && (
                          <button type="button" className={button.smallPrimary} onClick={newRide}>
                            Done
                          </button>
                        ),
                      )
                    ) : (
                      <p className="text-[15px] text-muted">{notice ? notice : !canSave ? "Sign in to save rides." : elapsed < 60 ? "Too short to save." : ""}</p>
                    )}
                    {!savedId && (
                      <button type="button" className={button.primary} onClick={newRide}>
                        New ride
                      </button>
                    )}
                  </>
                )}
              </div>
            </Panel>
          </div>
        )}

        {/* Over, the live numbers go: the end of the ride has its own. */}
        {(!ended || trial) && (
        <div data-tour="ride-player" ref={playerBox}>
          {editingFields && elapsed === 0 ? (
            <FieldEditor
              initial={fieldSets}
              initialSet={free ? "free" : "workout"}
              ftp={ftp}
              weightKg={weightKg}
              thresholdHr={thresholdHr}
              pluginFields={pluginFieldOptions(plugins)}
              saving={savingFields}
              chart={<WorkoutChart workout={shown} ftp={ftp} position={0} trace={[]} to={workoutDuration(shown)} className="h-36 w-full text-ink" />}
              onCancel={() => setEditingFields(false)}
              onDone={async (ride, keepCopy) => {
                setSavingFields(true);
                const result = canSave ? await saveRideFields({ ride, keepCopy }) : { ok: true, message: "" };
                setSavingFields(false);
                if (!result.ok) return setError(`Couldn't save the ride fields: ${result.message}`);
                setFieldSets(ride);
                setFieldPage(0);
                setEditingFields(false);
              }}
            />
          ) : (
          <PlayerView
            data={data}
            controls={controls}
            tools={
              <>
                {pip.supported && !ended && (
                  <button data-tour="ride-overlay" className={`${TOOL} ${pip.pip ? "bg-active text-ink" : ""}`} aria-pressed={!!pip.pip} onClick={() => (pip.pip ? pip.close() : openOverlay())}>
                    <OverlayIcon />
                    Overlay
                  </button>
                )}
                {/* Fields are only edited before a ride, never mid-ride (review U6). */}
                {elapsed === 0 && !running && !trial && (
                  <button className={TOOL} onClick={() => setEditingFields(true)}>
                    <FieldsIcon />
                    Edit fields
                  </button>
                )}
              </>
            }
            dock={
              isPhone() ? (
                <div className="flex gap-2">
                  <button className={`${button.primary} flex-1`} onClick={() => setPhoneHidden(false)}>
                    Ride screen
                  </button>
                  <button className={`${button.secondary} flex-1`} onClick={end}>
                    End ride
                  </button>
                </div>
              ) : (
                <button className={`${button.secondary} w-full`} onClick={end}>
                  End ride
                </button>
              )
            }
            extra={
              (elapsed > 0 || trainerTrouble) && (
              <>
                {/* Ride actions, quieter than the controls: End once a ride is under way, Save again if saving failed, Reset once one started. */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  {elapsed > 0 && !ended && !data.finished && !pausedMidRide(data) && (
                    <button className={`${button.secondary} max-md:hidden`} onClick={end}>
                      End ride
                    </button>
                  )}
                  {elapsed > 0 && (
                    <button
                      className={button.ghost}
                      onClick={() => {
                        if (unsaved && !window.confirm("Reset this ride? It hasn't been saved.")) return;
                        reset();
                      }}
                    >
                      {ended ? "New ride" : "Reset"}
                    </button>
                  )}
                </div>
                {/* The sensor bar shows the trainer's connected; only trouble with it is said here. */}
                {trainerTrouble && <p className="text-sm text-warning">{state.trainerStatus}</p>}
              </>
              )
            }
          />
          )}
        </div>
        )}

        {elapsed === 0 && !running && !trial && !ended && !editingFields && <StartBar data={data} controls={controls} player={playerBox} />}

        {!open && !trial && !ended && (
          <div data-tour="ride-editor">
            <WorkoutEditor
              key={loads}
              workout={baseWorkout}
              ftp={ftp}
              intensity={intensity}
              position={position}
              edited={edited}
              open={editorOpen}
              onToggle={() => setEditorOpen((o) => !o)}
              canSave={canSave}
              savedId={customId}
              onChange={editWorkout}
              onSaved={setCustomId}
            />
          </div>
        )}

        {!open && !trial && today && !running && elapsed === 0 && (
          <div data-tour="ride-outside">
            <SendToKaroo workout={workout} today={today} />
          </div>
        )}

        <div data-tour="ride-setup">
          <Panel
            // Collapsed, the title row's bottom margin stands in for the padding.
            className={setupOpen ? undefined : "pb-1 sm:pb-1"}
            title={
              <button type="button" onClick={() => setSetupOpen((o) => !o)} aria-expanded={setupOpen} className="flex items-center gap-2 hover:text-muted">
                <span aria-hidden className={`inline-block text-xs transition-transform ${setupOpen ? "rotate-90" : ""}`}>
                  ▶
                </span>
                Setup
              </button>
            }
            meta={
              <span className="num">
                {state.powerSource === "trainer" ? "Trainer power" : "Power meter"} · FTP {ftp} W{autoStartOn ? " · starts when you pedal" : ""}{pip.supported && overlayOnStart ? " · overlay opens on start" : ""}
              </span>
            }
          >
            {setupOpen && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
                  <section className="space-y-3">
                    <h3 className="text-sm font-medium">Start</h3>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={autoStartOn} onChange={(e) => toggleAutoStart(e.target.checked)} className="size-4 accent-[var(--ink)]" />
                      Start when I pedal
                    </label>
                    <p className="text-sm text-muted">
                      With a ride picked and the trainer connected, a few seconds of pedaling starts it. Stop pedaling and it pauses; pedal again and it
                      picks up.
                    </p>
                  </section>

                  <section className="space-y-3">
                    <h3 className="text-sm font-medium">Overlay</h3>
                    {pip.supported ? (
                      <>
                        <p className="text-sm text-muted">
                          Stays on top of Zwift, a video or anything else. Drag to resize.{" "}
                          {FULL_SCREEN_NOTE[pip.fullScreen]}
                        </p>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={overlayOnStart} onChange={(e) => toggleOverlayOnStart(e.target.checked)} className="size-4 accent-[var(--ink)]" />
                          Open when a ride starts
                        </label>
                        {overlayOnStart && autoStartOn && pip.needsClick && (
                          <p className="text-sm text-muted">Chrome only opens it from a click, so it opens when you click Start; if pedaling starts the ride, open it with Open overlay.</p>
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-muted">
                        {isPhone()
                          ? `On ${phoneWord()} the ride screen is the overlay: apps can't float a window over other apps here. Ride Zwift on your computer and keep this screen in view.`
                          : isDemo
                          ? "In the app, a small window with the interval, targets and what's next stays on top of whatever else you have open: Zwift, a video, a browser."
                          : "The overlay needs Chrome 116 or later on a desktop."}
                      </p>
                    )}
                  </section>

                  <section className="space-y-3">
                    <h3 className="text-sm font-medium">Power source</h3>
                    <Segmented
                      label="Power source"
                      options={[
                        { value: "trainer" as const, label: "Trainer" },
                        { value: "powerMeter" as const, label: "Power meter" },
                      ]}
                      value={state.powerSource}
                      onChange={pickPowerSource}
                    />
                    <p className="text-sm text-muted">
                      {state.powerSource === "trainer"
                        ? "Power and cadence come from the trainer."
                        : state.connected.powerMeter
                          ? "Power and cadence come from the power meter, and ERG targets are matched to it."
                          : "Connect the power meter to use it. Until then, the trainer's power counts."}
                    </p>
                    {state.powerSource === "powerMeter" && state.connected.powerMeter && state.connected.trainer && (
                      <p className="num text-sm text-muted">
                        Trainer {state.trainerWatts ?? "–"} W · power meter {state.meterWatts ?? "–"} W
                        {state.matchRatio !== undefined && state.matchRatio !== 1 && ` · trainer reads ${state.matchRatio > 1 ? "+" : ""}${Math.round((state.matchRatio - 1) * 1000) / 10}%`}
                      </p>
                    )}
                  </section>

                  <section className="space-y-3 text-sm">
                    <h3 className="font-medium">FTP{initialFtp ? <span className="font-normal text-muted"> · from Settings</span> : null}</h3>
                    <label className="flex items-center gap-2">
                      <input type="number" value={ftp} onChange={(e) => setFtp(Number(e.target.value) || 0)} className={`${input} num w-24`} aria-label="FTP" />
                      <span className="text-muted">W</span>
                    </label>
                    {initialFtp && ftp !== initialFtp ? (
                      <p className="text-muted">
                        This ride only; Settings keeps <span className="num text-ink">{initialFtp} W</span>.{" "}
                        <button type="button" onClick={() => setFtp(initialFtp)} className="text-ink underline underline-offset-4">
                          Reset
                        </button>
                      </p>
                    ) : (
                      <p className="text-muted">Changes here apply to this ride only.</p>
                    )}
                  </section>
                </div>
                <p className="text-sm text-muted">
                  Riding with Zwift open: in Zwift, pair your trainer for power, cadence and heart rate only, and leave &quot;Controllable&quot;
                  unpaired so Lactic keeps ERG control.
                </p>
              </div>
            )}
          </Panel>
        </div>
        {phoneLive && !phoneHidden && (
          <PhoneRide
            data={data}
            controls={controls}
            onHide={() => setPhoneHidden(true)}
            onDone={newRide}
            result={
              saveState === "saved" ? resultCard(null) : undefined
            }
            routeMap={
              routeOn && route.course.lat?.length ? (
                <Suspense fallback={null}>
                  <PhoneRouteMap source={route.course} plan={routePlan} ride={routeRide.current} onFail={() => undefined} className="h-full w-full" />
                </Suspense>
              ) : undefined
            }
          />
        )}
        {/* Room at the end of the page for the phone's docked ride controls. */}
        {isDocked(data) && <div aria-hidden="true" className="h-48 md:hidden" />}
        {pip.pip && (
          <OverlayPortal
            pip={pip.pip}
            data={data}
            controls={controls}
            onResize={resizeOverlay}
            onClose={() => {
              pip.close();
              window.focus();
            }}
          />
        )}
        {isDesktop && !isPhone() && <RemoteHost data={data} controls={controls} />}
        {isPhone() && <LiveActivityHost ride={data} controls={controls} />}
        {keepable && <UpdatingRide />}
        {resumed !== null && !running && <ResumedRide seconds={resumed} state={state} onResume={resume} onClose={() => setResumed(null)} />}
      </Page>
    </div>
  );
}

/** Factors with `reps` set to `factor`. */
function withFactor(factors: ReadonlyMap<number, number>, reps: number[], factor: number): ReadonlyMap<number, number> {
  const next = new Map(factors);
  for (const r of reps) next.set(r, factor);
  return next;
}

/** A window with a small one in its corner: the overlay. */
/** The player's own buttons, quieter than the ride controls. */
const TOOL = "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-raised px-2.5 text-sm text-muted transition-colors hover:bg-active hover:text-ink";

function FieldsIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-4" fill="none" stroke="currentColor" strokeWidth={1.5}>
      <rect x="1.5" y="2.5" width="5.5" height="5" rx="1" />
      <rect x="9" y="2.5" width="5.5" height="5" rx="1" />
      <rect x="1.5" y="9.5" width="13" height="4" rx="1" />
    </svg>
  );
}

function OverlayIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-4" fill="none" stroke="currentColor" strokeWidth={1.5}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
      <rect x="8" y="8" width="5" height="4" rx="0.5" fill="currentColor" />
    </svg>
  );
}
