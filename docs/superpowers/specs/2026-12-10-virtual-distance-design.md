# Virtual rides

## Intent

Give riders a virtual road position and distance from power during indoor rides, including workouts, and let free riders follow an imported course or generated terrain. Clearly distinguish simulated distance from outdoor GPS distance.

## Approach

Use Lactic's existing course profile and cycling power model in a pure ride simulation engine. A second approach would duplicate the Speedometer plugin's flat-road model and build a separate course model, but it would create conflicting results and duplicate physics. A third would rely on trainer-reported speed; that depends on hardware and does not consistently describe the selected terrain. The shared course model works with any power source and keeps the calculation in Lactic.

## Behavior

- Riders can use flat simulation during workouts without changing ERG resistance. Free rides controlled by Lactic can select a GPX/TCX/FIT course or a generated flat, rolling, or climbing course of a chosen length. Existing imported event courses should be selectable when available. Routes stop at the finish; riders can end early.
- Position advances only during recorded ride seconds. Missing power does not create distance. Pausing, resuming, reset, throttled timers, and trainer disconnects must preserve consistent position and control. Do not control a trainer owned by another app.
- Use the existing road bike defaults (8.5 kg bike, CdA 0.32, Crr 0.0045, no wind) and the rider's saved weight. Expose the assumptions and permit adjustments. Missing rider weight requires a clear prompt, rather than silently inventing a rider's mass.
- The true road grade drives the physics. Trainer difficulty scales grade sent to the trainer, initially 100%, adjustable during the ride; it does not change simulated distance. Never send route grades during an ERG workout or when another application controls the trainer.
- Display explicitly labeled virtual speed and distance, with route progress and grade when a course is selected. Respect distance units. Keep simulated course coordinates separate from outdoor GPS tracks and mark FIT files as virtual activities.
- Persist virtual status, total distance, and sampled speed and cumulative distance in additive storage. FIT exports include speed and distance records and total distance, with FIT virtual-activity sub-sport. Ensure both immediate uploads and later exports use those records; keep them identifiable as simulated. Explain that downstream services may interpret FIT indoor metadata differently.
- Preserve existing rides, imports, exports, trainer controls, and workout behavior. Document the feature in README and What's new.

## Verification

Test flat, climbing, descending, zero/missing power, varied mass and model settings; generated and imported profiles, exact finish and early termination; pause and catch-up; SIM grade scaling and ERG/other-app exclusion; storage round trips, FIT records and indoor metadata, and existing ride exports. Run the project's typecheck, lint, tests, and build before pushing.

## Resolved edge cases

- Zero power stops the simulation; missing or stale power must not be replayed as valid motion. A delayed timer cannot reconstruct readings that were never recorded; stop distance until a fresh power reading arrives. This intentionally does not simulate downhill coasting.
- Courses without elevation are identified as flat in the picker. Interpolate only within the course and clamp the final partial segment to the course length. Generated profiles are deterministic, bounded to 1–200 km, and limited to grades the trainer can accept.
- A persistent virtual flag accompanies the activity, not only the stream. Virtual rides must be excluded from outdoor race comparisons; FIT virtual-activity metadata signals the simulated context, but external services ultimately decide how they classify records.
- For trainer ownership, another application always wins. Route grade applies only to an active Lactic-controlled route free ride; workout targets and sprint behavior retain their existing priority. On completion, stop the clock and trainer control and prevent auto-resume. A completed ride shorter than the existing 60-second minimum follows the same save policy as other rides.
- Settings are retained with the rider's existing preferences. The rider can adjust difficulty while riding, while model settings are fixed at the ride's start to make the saved data reproducible.

## Workout on a route

A workout can follow the selected route while the workout controls the trainer in ERG. The route grade affects simulated speed, not resistance. The workout continues if it outlasts the course, with position and distance held at the finish. For imported and saved courses, recorded course positions are kept in a virtual route separate from outdoor GPS tracks and written to FIT files marked as virtual activities; generated terrain has no real-world coordinates.

## Route ends

Before starting, the rider can stop at the end, loop to the start, or reverse at each end. Loop and reverse retain cumulative ride distance; reverse also reverses the grade and retraces the stored course. A point-to-point loop jumps from its finish to its start, so the FIT map can show a connecting line. ERG workouts continue to follow their targets in each mode.
