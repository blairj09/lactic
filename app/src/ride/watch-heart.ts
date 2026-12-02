// The Apple Watch as a ride's heart rate (web/lib/ble/heart-source.ts), wherever the ride is.
//
// On the iPhone: the ride starting asks the Watch to start a workout (plugins/lactic-phone
// WatchRide.swift), and each heart rate it sends comes back here as a plugin event. Its Pause, Skip
// and End arrive as ride controls, like the lock screen's (src/phone/live-activity.ts).
//
// On the computer: nothing reaches the Watch from here. The ride's answers to the iPhone say
// whether the Watch is wanted (`wantsWatch`); Lactic on the iPhone starts it and sends each heart
// rate over the paired link (src/phone/computer.ts hands it to `fromPhone`). Everything stays on
// the home network.

import { useEffect, useRef } from "react";
import type { PlayerData } from "@/app/ride/player";
import { HEART_SOURCE_PREF, type HeartSource } from "@/lib/ble/heart-source";
import type { SensorHub } from "@/lib/ble/sensor-hub";
import { invoke, isDesktop, isPhone, os } from "~/platform/native";

/** The Ride page's hub and whether its ride is under way, for the iPhone's requests. */
let current: { hub: SensorHub; active: boolean } | null = null;

/** The computer's ride takes its heart rate from the Watch and is under way: start it, keep it going. */
export function wantsWatch(): boolean {
  return !!current && current.active && current.hub.getState().heartSource === "watch";
}

/** A heart rate from the Watch, through the iPhone. Answers whether it's still wanted. */
export function fromPhone(bpm: unknown): boolean {
  if (!wantsWatch() || typeof bpm !== "number") return false;
  current!.hub.watchHeartRate(bpm);
  return true;
}

/** Picks where heart rate comes from, for this ride and the next ones on this device. */
export function pickHeartSource(hub: SensorHub | null, source: HeartSource) {
  try {
    localStorage.setItem(HEART_SOURCE_PREF, source);
  } catch {}
  hub?.setHeartSource(source);
}

/** Whether an Apple Watch can be offered: on an iPhone that has one with Lactic, or a computer with a paired phone. */
export async function appleWatchAvailable(): Promise<boolean> {
  if (!isDesktop) return false;
  if (os() === "ios") {
    const s = await invoke<{ available: boolean }>("plugin:lactic-phone|watch_status").catch(() => null);
    return !!s?.available;
  }
  if (isPhone()) return false;
  const s = await invoke<{ devices: unknown[] }>("phone_status").catch(() => null);
  return !!s?.devices?.length;
}

/**
 * The Ride page renders this: it starts the Watch with the ride (on the iPhone), feeds its heart
 * rate to the hub, and on the computer lets the iPhone's requests find the ride.
 */
export function useWatchHeart(hub: SensorHub, data: Pick<PlayerData, "running" | "elapsed" | "ended">, onError: (message: string) => void) {
  const { heartSource } = hub.getState();
  const active = heartSource === "watch" && (data.running || data.elapsed > 0) && !data.ended;
  const errorRef = useRef(onError);
  errorRef.current = onError;

  // The computer: the iPhone's requests read this.
  useEffect(() => {
    if (!isDesktop || isPhone()) return;
    current = { hub, active };
    if (active) hub.watchStarting();
  }, [hub, active]);
  useEffect(
    () => () => {
      if (current?.hub === hub) current = null;
    },
    [hub],
  );

  // The iPhone: start the Watch as the ride starts, and listen to it.
  useEffect(() => {
    if (os() !== "ios" || !active) return;
    hub.watchStarting();
    invoke("plugin:lactic-phone|watch_start").catch((e: unknown) => {
      errorRef.current(`Couldn't start Lactic on your Apple Watch: ${e instanceof Error ? e.message : String(e)}`);
    });
    let stop: (() => void) | null = null;
    let gone = false;
    void import("@tauri-apps/api/core")
      .then((core) => core.addPluginListener("lactic-phone", "watchHeartRate", (e: { bpm: number }) => hub.watchHeartRate(e.bpm)))
      .then((l) => (gone ? void l.unregister() : (stop = () => void l.unregister())))
      .catch(() => {});
    return () => {
      gone = true;
      stop?.();
    };
  }, [hub, active]);

  // The ride over: back to waiting for the next one.
  useEffect(() => {
    if (!active) hub.watchDone();
  }, [hub, active]);
}
