"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_SPORTS, sports, SPORTS_EVENT, type Sports } from "./sports";

function subscribe(onChange: () => void) {
  window.addEventListener(SPORTS_EVENT, onChange);
  return () => window.removeEventListener(SPORTS_EVENT, onChange);
}

/** What the rider trains, following changes from Settings or the coach. */
export function useSports(): Sports {
  return useSyncExternalStore(subscribe, sports, () => DEFAULT_SPORTS);
}
