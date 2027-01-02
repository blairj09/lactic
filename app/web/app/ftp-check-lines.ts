// What the FTP check rests on, in words, for Today's card and FTP details.

import type { FtpReading } from "@/lib/engine/ftp-rides";

export interface CheckLine {
  label: string;
  text: string;
  /** "263 W". */
  says: string;
}

const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function checkLines({ effort, since }: FtpReading): CheckLine[] {
  const lines: CheckLine[] = [];
  if (effort) lines.push({ label: "Hard 20 minutes", text: `${Math.round(effort.best)} W on ${day(effort.date)}.`, says: `${Math.round(effort.watts)} W` });
  if (since !== null) lines.push({ label: "Efforts since", text: "Your best ones, scaled to the same heart rate.", says: `${since} W` });
  return lines;
}
