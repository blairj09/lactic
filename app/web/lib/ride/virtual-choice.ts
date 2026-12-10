/** Selecting a route chooses the ride and trainer mode needed to follow its grades. */
export function virtualRoadChoice<S extends string>(mode: "off" | "flat" | "course", source: S, trainer: "lactic" | "app"): { source: S | "free"; trainer: "lactic" | "app" } {
  return mode === "course" ? { source: "free", trainer: "lactic" } : { source, trainer };
}
