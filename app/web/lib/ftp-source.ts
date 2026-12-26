// Where new FTPs come from: the rider's normal rides (checked every four weeks, engine/ftp-rides.ts), or
// tests only. Kept in localStorage and copied to a paired phone (src/settings/shared-prefs.ts).

export type FtpSource = "rides" | "tests";

export const FTP_SOURCE_KEY = "ftp.source";
/** The app setting holding the day the last FTP check was answered. */
export const FTP_ANSWERED = "ftp.check.answered";

/** Rides unless the rider picked tests only. */
export function ftpSource(): FtpSource {
  try {
    return globalThis.localStorage?.getItem(FTP_SOURCE_KEY) === "tests" ? "tests" : "rides";
  } catch {
    return "rides";
  }
}

export function setFtpSource(source: FtpSource) {
  localStorage.setItem(FTP_SOURCE_KEY, source);
}
