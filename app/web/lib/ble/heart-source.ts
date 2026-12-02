// Where a ride's heart rate comes from: a Bluetooth strap or sport watch that broadcasts like one,
// or an Apple Watch through Lactic on the iPhone (src/ride/watch-heart.ts). Pure, so it tests in Node.

export type HeartSource = "strap" | "watch";

/** The rider's pick, per device (Settings → Bluetooth devices, or the Pair heart rate sheet). */
export const HEART_SOURCE_PREF = "ride.heartSource";

export function readHeartSource(value: string | null | undefined): HeartSource {
  return value === "watch" ? "watch" : "strap";
}

/**
 * The Apple Watch's part in a ride. ready: picked, the ride hasn't started. starting: the Watch
 * was asked to start, no heart rate yet. live: heart rate is coming in. waiting: it stopped
 * coming (out of reach, the Watch's workout ended).
 */
export type WatchStatus = "off" | "ready" | "starting" | "live" | "waiting";

/** Without a heart rate from the Watch for this long, it counts as gone (ms). */
export const WATCH_STALE_MS = 15_000;

/** What a heart rate row says for the Watch; `phone` is the ride on the iPhone itself. */
export function watchLine(status: WatchStatus, phone: boolean): string {
  switch (status) {
    case "live":
      return phone ? "Apple Watch" : "Apple Watch · through iPhone";
    case "starting":
      return phone ? "Starting on your Apple Watch..." : "Starting on your Apple Watch through your iPhone...";
    case "waiting":
      return phone ? "Waiting for your Apple Watch" : "Waiting for your iPhone. Keep it nearby, on the same Wi-Fi.";
    default:
      return "Apple Watch · starts with your ride";
  }
}

/** Sport watches that broadcast heart rate like a strap, and how to turn it on. */
export const SPORT_WATCHES: { name: string; how: string }[] = [
  { name: "Garmin", how: "Open the controls menu (hold the light button) and choose Broadcast Heart Rate. Some older models only broadcast over ANT+, which Lactic can't read." },
  { name: "Polar", how: "Turn on Share HR with other devices from the quick menu or the training view, depending on the model." },
  { name: "Coros", how: "Turn on Heart Rate Broadcast in the watch's settings or toolbox." },
  { name: "Wahoo", how: "Look for heart rate broadcast in the watch's settings." },
  { name: "Suunto", how: "Look for heart rate broadcast in the watch's settings. Newer models send it over Bluetooth." },
  { name: "WHOOP", how: "Turn on Heart Rate Broadcast in the WHOOP app's device settings." },
  { name: "Wear OS", how: "Pixel Watch, Galaxy Watch and other Wear OS watches don't broadcast by themselves. A heart rate broadcast app from the Play Store on the watch makes it show up like a strap." },
];
