// Lactic's window: the web app's screens, routed in the window, with the coach drawer beside them.

import { useCallback, useEffect, useRef, useState } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { APP_START_EVENT, useAppStartWatch } from "~/ride/app-start";
import CoachDrawer from "@/app/coach/coach-drawer";
import DrawerBoundary from "@/app/coach/drawer-boundary";
import NewDayRefresh from "@/components/new-day-refresh";
import PullToRefresh from "@/components/pull-to-refresh";
import Sheet from "@/components/sheet";
import { pageShown, pageUnder, sheetDepth } from "./sheet-place";
import { ServerPage } from "./server-page";
import { PlaceKeeper } from "./place-keeper";
import { setNavigator } from "~/shims/next-navigation";
import { refreshCoachMode, useCoachMode, useMcpOn } from "./coach-mode";
import { getSetting } from "~/settings/store";
import { loadFeatures } from "~/settings/features";
import { RUNNING_OFFERED } from "@/lib/sports";
import { loadSports } from "~/settings/sports";
import { loadLayout } from "@/lib/layout-data";
import { setCurrentTabs } from "@/lib/layout-tabs";
import { createClient as createDb } from "~/db/supabase-client";
import { loadExperiments } from "~/settings/experiments";
import { startBackground } from "~/integrations/background";
import "~/integrations/apple-health";
import "~/integrations/strava";
import "~/integrations/garmin";
import { SharingPrompt } from "~/ai/sharing-prompt";
import { BluetoothPicker } from "~/bluetooth/picker";
import { startMcpBridge } from "~/mcp/bridge";
import { ExternalSuggestions } from "~/mcp/suggestions";
import { Tour } from "~/tour/tour";
import { installSupportTools } from "~/support/tools";
import { UpdatePrompt } from "~/updates/prompt";
import { UndoToast } from "~/history/undo-toast";
import { HandoffSheet } from "~/handoff/sheet";
import { RideHost } from "~/ride/ride-host";
import { RecoverRide } from "~/ride/recover-ride";
import { RouteInbox } from "~/routes/inbox";
import { isPhone } from "~/platform/native";
import { startPhoneBridge } from "~/phone/computer";
import { PhoneWelcome, SOLO } from "~/phone/welcome";
import { ComputerRide } from "~/phone/remote";
import { PipRide } from "~/phone/pip-ride";
import { SettingsShortcut } from "~/settings/shell";

// The coach's tools for checking and fixing the app itself (gear, intervals.icu, its own setup).
installSupportTools();

const today = () => import("@/app/(today)/page");
const plan = () => import("@/app/plan/page");
const progress = () => import("@/app/progress/page");
const vo2max = () => import("@/app/progress/vo2max/page");
const health = () => import("@/app/health/page");
const metric = () => import("@/app/health/[metric]/page");
const ftp = () => import("@/app/ftp/page");
const ride = () => import("@/app/ride/page");
const drawRoute = () => import("@/app/ride/draw/page");
const lift = () => import("@/app/lift/page");
// Only in the app while it's offered (sports.ts).
const hyrox = RUNNING_OFFERED ? () => import("@/app/hyrox/page") : null;
const rideDetail = () => import("@/app/rides/[id]/page");
const raceReport = () => import("@/app/rides/[id]/race/page");
const preRace = () => import("@/app/plan/events/[id]/page");
const settings = () => import("~/settings/page");
const onboarding = () => import("~/onboarding/page");
const overlay = () => import("~/ride/overlay-window");
const rideSheet = () => import("./sheets").then((m) => ({ default: m.RideSheet }));
const metricSheet = () => import("./sheets").then((m) => ({ default: m.MetricSheet }));
const vo2maxSheet = () => import("./sheets").then((m) => ({ default: m.Vo2maxSheet }));

/** A ride or a Health number over the page it was opened from. */
function SheetHost() {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <Sheet label={location.pathname.startsWith("/rides/") ? "Ride" : "Health"} onClose={() => navigate(-sheetDepth(location))} onExpand={() => navigate(location.pathname + location.search, { replace: true })}>
      <Routes>
        <Route path="/rides/:id" element={<ServerPage load={rideSheet} sheet />} />
        <Route path="/health/:metric" element={<ServerPage load={metricSheet} sheet />} />
        <Route path="/progress/vo2max" element={<ServerPage load={vo2maxSheet} sheet />} />
      </Routes>
    </Sheet>
  );
}

function NavigatorBridge() {
  const navigate = useNavigate();
  useEffect(() => setNavigator((to, opts) => navigate(to, opts)), [navigate]);
  return null;
}

/** Start with Zwift: when Zwift, Rouvy or MyWhoosh opens, the Ride page gets a free ride ready. */
function AppStartWatcher({ pathname }: { pathname: string }) {
  const navigate = useNavigate();
  const go = useCallback(() => {
    if (pathname === "/ride") window.dispatchEvent(new CustomEvent(APP_START_EVENT));
    else navigate("/ride?source=free&trainer=app");
  }, [navigate, pathname]);
  useAppStartWatch(go);
  return null;
}

function Lazy({ load }: { load: () => Promise<{ default: React.ComponentType }> }) {
  const [C, setC] = useState<React.ComponentType | null>(null);
  useEffect(() => {
    void load().then((m) => setC(() => m.default));
  }, [load]);
  return C ? <C /> : null;
}

function Shell() {
  const location = useLocation();
  const under = pageUnder(location);
  // The page stays the very one it was while a sheet opens and closes over it: a range picked on it changes
  // its address in place, and reading that back on close would load it afresh.
  const last = useRef({ location, page: under ?? location });
  if (last.current.location !== location) last.current = { location, page: pageShown(last.current, location) };
  const shown = last.current.page;
  const mode = useCoachMode();
  const mcp = useMcpOn();
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  // The iPhone app starts by pairing with the computer, unless the rider chose to go without one.
  const [solo, setSolo] = useState<boolean | null>(isPhone() ? null : true);
  useEffect(() => {
    if (isPhone()) void getSetting<boolean>(SOLO, false).then(setSolo);
    void refreshCoachMode();
    // What the rider tracks and their tab order are read before the first screen, so nothing they turned off flashes up.
    void Promise.all([loadFeatures(), loadSports(), loadExperiments(), loadLayout(createDb() as never).then((l) => setCurrentTabs(l.tabs))])
      .catch(() => {})
      .then(() => getSetting("onboarding.done", false))
      .then(setOnboarded);
    const onSettings = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (key === "onboarding.done") void getSetting("onboarding.done", false).then(setOnboarded);
      if (key === "coach.setup") void refreshCoachMode();
      // Picked on the paired computer or phone.
      if (key === "sports") void loadSports();
      // A coach setup or key that arrives from the paired computer or phone turns the built-in coach on or off.
      if (key === "coach.setup" || key === "secrets") void import("~/boot/env").then((m) => m.applyEnv());
      if (key === SOLO && isPhone()) void getSetting<boolean>(SOLO, false).then(setSolo);
    };
    window.addEventListener("lactic:settings", onSettings);
    return () => window.removeEventListener("lactic:settings", onSettings);
  }, []);
  useEffect(() => {
    // The iPhone leaves intervals.icu and the Health folder to the computer; it syncs with it instead.
    if (isPhone()) {
      let stop: (() => void) | null = null;
      let gone = false;
      void import("~/phone/start").then((m) => {
        if (!gone) stop = m.startPhone();
      });
      return () => {
        gone = true;
        stop?.();
      };
    }
    if (onboarded) return startBackground();
  }, [onboarded]);
  // Apple Health that a paired iPhone sends straight here.
  useEffect(() => (window.location.hash.startsWith("#/overlay") ? undefined : startPhoneBridge()), []);
  // The overlay window runs this app too; only the main window answers the MCP server.
  useEffect(() => (window.location.hash.startsWith("#/overlay") ? undefined : startMcpBridge()), []);
  if (onboarded === null || solo === null) return null;
  if (!onboarded && !solo) return <PhoneWelcome onSolo={() => setSolo(true)} />;
  return (
    <>
      <NavigatorBridge />
      {onboarded && <AppStartWatcher pathname={shown.pathname} />}
      {onboarded && <SettingsShortcut />}
      <PlaceKeeper page={shown} sheet={!!under} />
      <Routes location={shown}>
        <Route path="/overlay" element={<Lazy load={overlay} />} />
        <Route path="/welcome/*" element={<Lazy load={onboarding} />} />
        {!onboarded ? (
          <Route path="*" element={<Navigate to="/welcome" replace />} />
        ) : (
          <>
        <Route path="/" element={<ServerPage load={today} />} />
        <Route path="/plan" element={<ServerPage load={plan} />} />
        <Route path="/plan/events/:id" element={<ServerPage load={preRace} />} />
        <Route path="/progress" element={<ServerPage load={progress} />} />
        <Route path="/progress/vo2max" element={<ServerPage load={vo2max} />} />
        <Route path="/health" element={<ServerPage load={health} />} />
        <Route path="/health/:metric" element={<ServerPage load={metric} />} />
        <Route path="/ftp" element={<ServerPage load={ftp} />} />
        {/* Drawn by RideHost, which keeps it running on other screens during a ride. */}
        <Route path="/ride" element={null} />
        <Route path="/ride/draw" element={<ServerPage load={drawRoute} />} />
        <Route path="/lift" element={<ServerPage load={lift} />} />
        {hyrox && <Route path="/hyrox" element={<ServerPage load={hyrox} />} />}
        <Route path="/rides/:id" element={<ServerPage load={rideDetail} />} />
        <Route path="/rides/:id/race" element={<ServerPage load={raceReport} />} />
        <Route path="/settings" element={<ServerPage load={settings} />} />
        <Route path="/analysis" element={<Navigate to="/progress" replace />} />
        <Route path="/rides" element={<Navigate to="/progress?tab=rides" replace />} />
        <Route path="/plugins" element={<Navigate to="/settings?section=plugins" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
          </>
        )}
      </Routes>
      {onboarded && <RideHost load={ride} location={shown} />}
      {onboarded && under && <SheetHost />}
      <NewDayRefresh />
      {onboarded && <PullToRefresh />}
      <BluetoothPicker />
      {!isPhone() && <UpdatePrompt />}
      <UndoToast />
      {onboarded && <RecoverRide />}
      {onboarded && isPhone() && <RouteInbox />}
      {onboarded && !isPhone() && <HandoffSheet />}
      {onboarded && isPhone() && <ComputerRide page={shown.pathname} />}
      {isPhone() && <PipRide />}
      {onboarded && isPhone() && <SharingPrompt />}
      {onboarded && <Tour />}
      {onboarded && mcp && <ExternalSuggestions />}
      {mode === "builtin" && (
        <DrawerBoundary>
          <CoachDrawer />
        </DrawerBoundary>
      )}
    </>
  );
}

export default function App() {
  // The ride overlay window runs this app too, but shows only the overlay.
  if (window.location.hash.startsWith("#/overlay")) return <Lazy load={overlay} />;
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  );
}
