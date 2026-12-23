// The tour's stops: each one opens a screen and points at a part of it.

import type { CoachMode } from "~/ai/settings";
import { ALL_FEATURES, hasHealth, type Features } from "@/lib/features";
import { DEFAULT_SPORTS, type Sports } from "@/lib/sports";

export interface TourStep {
  id: string;
  /** The screen to open. */
  route?: string;
  /** data-tour value of the element to point at; none puts the card in the middle. */
  target?: string;
  title: string;
  body: string;
  /** Only shown for some coach modes. */
  coach?: CoachMode[];
  /** Left out on phones, where the Ride screen is laid out for the bike. */
  computerOnly?: boolean;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: "hello",
    route: "/",
    title: "Welcome to Lactic",
    body: "A one-minute look at each screen?",
  },
  {
    id: "today",
    route: "/",
    target: "today",
    title: "Today",
    body: "Today's workout, recovery and how you're trending.",
  },
  {
    id: "plan",
    route: "/plan",
    target: "plan",
    title: "Plan",
    body: "Your weeks and a fitness forecast. Drag a day to move it.",
  },
  {
    id: "ride",
    route: "/ride",
    target: "ride",
    title: "Ride",
    body: "Lactic sets the trainer, so you just pedal.",
  },
  {
    id: "ride-pick",
    route: "/ride",
    target: "ride-pick",
    computerOnly: true,
    title: "What to ride",
    body: "Today's workout first, or choose from a growing library of workouts.",
  },
  {
    id: "ride-overlay",
    route: "/ride",
    target: "ride-overlay",
    computerOnly: true,
    title: "Overlay",
    body: "A small window that stays on top of other apps.",
  },
  {
    id: "progress",
    route: "/progress",
    target: "progress",
    title: "Progress",
    body: "Fitness, power curve and every ride.",
  },
  {
    id: "health",
    route: "/health",
    target: "health",
    title: "Health",
    body: "Sleep, HRV and weight over time.",
  },
  {
    id: "coach",
    route: "/",
    target: "coach",
    coach: ["builtin"],
    title: "Coach",
    body: "Ask anything. Suggested changes wait for your OK.",
  },
  {
    id: "coach-external",
    route: "/",
    target: "coach",
    coach: ["external"],
    title: "Your AI coach",
    body: "Chat in your own AI app, like Claude. Its suggested changes wait for your OK in Lactic.",
  },
  {
    id: "settings",
    route: "/settings",
    target: "settings",
    title: "Settings",
    body: "Gear, connections, coach and backups.",
  },
];

/** The first real stop, past the welcome card: for when the rider just asked for the tour. */
export const FIRST_STOP = 1;

/** The stops for this coach mode and device, without Health when the rider tracks neither recovery nor weight. */
/** The Ride stops are left out for riders who don't cycle. */
export const stepsFor = (mode: CoachMode, tracking: Features = ALL_FEATURES, phone = false, trains: Sports = DEFAULT_SPORTS) =>
  TOUR_STEPS.filter(
    (s) =>
      (!s.coach || s.coach.includes(mode)) &&
      (s.id !== "health" || hasHealth(tracking)) &&
      !(phone && s.computerOnly) &&
      (trains.cycling || !s.id.startsWith("ride")),
  ).map((s) =>
    s.id === "health" && !(tracking.recovery && tracking.weight)
      ? { ...s, body: tracking.recovery ? "Sleep, HRV and resting heart rate over time." : "Your weight over time." }
      : s,
  );
