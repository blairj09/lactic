/** Selecting a route chooses the ride and trainer mode needed to follow its grades. */
export function virtualRoadChoice<S extends string>(mode: "off" | "flat" | "course", source: S, trainer: "lactic" | "app"): { source: S | "free"; trainer: "lactic" | "app" } {
  return mode === "course" && source === "free" ? { source, trainer: "lactic" } : { source, trainer };
}

/** Route grade drives resistance only on a Lactic-controlled free ride. */
export function routeControlsTrainer(mode: "off" | "flat" | "course", source: string, trainer: "lactic" | "app", weightKg: number | null): boolean {
  return mode === "course" && source === "free" && trainer === "lactic" && !!weightKg;
}
