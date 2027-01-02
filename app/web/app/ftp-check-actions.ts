"use server";

// The FTP check (Today's card and FTP details): use the new FTP or keep the old one, and Settings' choice of
// where new FTPs come from.

import { revalidatePath } from "next/cache";
import { setSetting } from "~/settings/store";
import { loadAthlete } from "@/lib/activities";
import { localDate } from "@/lib/engine/activity";
import type { FtpAnswer } from "@/lib/engine/ftp-rides";
import { FTP_ANSWERED, setFtpSource, type FtpSource } from "@/lib/ftp-source";
import { createClient } from "@/lib/supabase/server";
import { setFtp, type ActionResult } from "./actions";

/** Remembers the check was answered today, so the next is four weeks away. */
async function answered() {
  const athlete = await loadAthlete(await createClient());
  await setSetting(FTP_ANSWERED, { date: localDate(new Date(), athlete.timezone) } satisfies FtpAnswer);
}

export async function acceptFtp(watts: number): Promise<ActionResult> {
  const result = await setFtp(watts, "rides");
  // Answered too, so undoing it doesn't bring the same check straight back.
  if (result.ok) await answered().catch(console.error);
  revalidatePath("/", "layout");
  return result;
}

export async function keepFtp(): Promise<ActionResult> {
  try {
    await answered();
    revalidatePath("/", "layout");
    return { ok: true, message: "" };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export async function saveFtpSource(source: FtpSource): Promise<void> {
  setFtpSource(source);
  revalidatePath("/", "layout");
}
