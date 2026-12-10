# Virtual distance implementation plan

**Goal:** Add clearly identified simulated speed and distance to indoor rides and route-controlled trainer rides.

**Architecture:** Reuse the course model in a pure simulation engine. Record cumulative distance and speed with an explicit virtual activity flag, and connect the same recording to every FIT export. Integrate course selection and trainer control into the existing ride lifecycle.

**Tech stack:** TypeScript, React, Vitest, SQLite, FIT.

**Spec:** `docs/superpowers/specs/2026-12-10-virtual-distance-design.md`.

## Global constraints

Preserve existing workouts and trainer ownership. The course grade affects speed; difficulty scales trainer grade alone. Simulated rides are indoor and never masquerade as outdoor GPS activities.

## Tasks

1. Test and implement the pure model: deterministic bounded terrain, profile interpolation and finishing, rider and bike parameters, no movement without fresh positive power.
2. Test and implement additive persistence and FIT encoding of virtual status, speed and cumulative distance, including all later exports and outdoor comparison exclusion.
3. Test and integrate the ride clock, controls, course selection, difficulty, safety guards, finish and reset, and virtual ride fields using the simulation model.
4. Add rider-facing documentation, run typecheck, lint, full test suite and build, and review the full change.
