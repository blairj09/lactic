// The FTP check's signs in words, for Today's card and FTP details.

import type { FtpReading } from "@/lib/engine/ftp-rides";

export interface SignLine {
  label: string;
  text: string;
  /** "about 298 W", "at least 281 W". */
  says: string;
}

export function signLines({ signs: { heartRate: h, workouts: w, allOut, floor } }: FtpReading): SignLine[] {
  const lines: SignLine[] = [];
  if (h) {
    const now = Math.round(h.now);
    const before = Math.round(h.before);
    const moved = now === before ? "the same as when you set your FTP" : `${now < before ? "down" : "up"} from ${before}`;
    lines.push({ label: "Heart rate", text: `${Math.round(h.power)} W now sits at ${now} bpm, ${moved}.`, says: `about ${Math.round(h.watts)} W` });
  }
  if (w) {
    const done = w.finished === w.sessions ? `Finished all ${w.sessions} hard sessions` : `Finished ${w.finished} of ${w.sessions} hard sessions on target`;
    lines.push({ label: "Workouts", text: `${done}${w.felt === null ? "" : `, felt ${Math.round(w.felt)} of 10 on average`}.`, says: `about ${Math.round(w.watts)} W` });
  }
  if (allOut) lines.push({ label: "Best efforts", text: `${Math.round(allOut.best)} W for 20 minutes, all out.`, says: `about ${Math.round(allOut.watts)} W` });
  else if (floor !== null) lines.push({ label: "Best efforts", text: "The least your FTP can be.", says: `at least ${floor} W` });
  return lines;
}
