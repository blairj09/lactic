// What the iPhone app runs while it's open, in place of the computer's background jobs: syncing
// with the computer, and Apple Health both ways. A phone used without a computer runs intervals.icu
// itself; once paired, the computer does that.

import { setPullRefreshWork } from "@/lib/pull-refresh";
import { syncPhoneHealth } from "./health";
import { startLink, syncWithComputer } from "./link";
import { onHealthWake, phoneStatus } from "./plugin";
import { openTodayIfTapped } from "./notices";
import { startWatchLift } from "./watch-lift";
import { updateWidget } from "./widget";

const INTERVALS_EVERY_MS = 20 * 60_000;
/** While the app is open, Health is read again this often, in case a wake or a return to the app was missed. */
const HEALTH_EVERY_MS = 15 * 60_000;

async function intervalsIfAlone() {
  if ((await phoneStatus()).paired) return;
  const { syncNow } = await import("~/integrations/background");
  await syncNow("intervals");
}

export function startPhone(): () => void {
  const stopLink = startLink();
  const stopWatchLift = startWatchLift();
  const alone = () => void intervalsIfAlone().catch(() => {});
  const firstAlone = setTimeout(alone, 3000);
  const aloneTimer = setInterval(alone, INTERVALS_EVERY_MS);
  // Health first, so a new night is in before the sync carries it to the computer.
  const both = () =>
    void syncPhoneHealth()
      .then(() => syncWithComputer())
      .finally(() => updateWidget());
  both();
  const healthTimer = setInterval(() => {
    if (document.visibilityState === "visible") both();
  }, HEALTH_EVERY_MS);
  // Pulling down a page reads Health and syncs now, then the page refetches.
  const stopPull = setPullRefreshWork(() =>
    syncPhoneHealth()
      .then(() => syncWithComputer())
      .finally(() => updateWidget()),
  );
  void openTodayIfTapped();
  const onVisible = () => {
    if (document.visibilityState === "visible") {
      void openTodayIfTapped();
      both();
    }
    // Leaving the app: the widgets get whatever was done in it (a check-in, a ride).
    else void updateWidget();
  };
  document.addEventListener("visibilitychange", onVisible);
  // Synced rides from the computer may be new rides to write to Health.
  const onData = () => void import("./health").then((h) => h.writeRides());
  const stopWake = onHealthWake(both).catch(() => () => {});
  let last = 0;
  let widgetTimer: ReturnType<typeof setTimeout> | undefined;
  const onChanged = () => {
    clearTimeout(widgetTimer);
    widgetTimer = setTimeout(() => void updateWidget(), 5000);
    if (Date.now() - last > 60_000) {
      last = Date.now();
      onData();
    }
  };
  window.addEventListener("lactic:data-changed", onChanged);
  return () => {
    clearTimeout(firstAlone);
    clearInterval(aloneTimer);
    clearInterval(healthTimer);
    stopPull();
    clearTimeout(widgetTimer);
    stopLink();
    stopWatchLift();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("lactic:data-changed", onChanged);
    void stopWake.then((s) => s());
  };
}
