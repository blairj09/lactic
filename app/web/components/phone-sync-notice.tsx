"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { syncNotice, watchPhoneSync, type PhoneSync } from "@/lib/phone-sync";

/** On the phone's Today: the phone hasn't synced with the computer for a while, and why. */
export function PhoneSyncNotice() {
  const [s, setS] = useState<PhoneSync | null>(null);
  useEffect(() => watchPhoneSync(setS), []);
  const text = syncNotice(s);
  if (!text) return null;
  return (
    <div role="status" className="mb-4 flex items-start justify-between gap-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2.5 text-sm text-warning">
      <span>{text}</span>
      <Link href="/settings#computer" className="flex-none font-medium text-ink underline underline-offset-4">
        Fix
      </Link>
    </div>
  );
}
