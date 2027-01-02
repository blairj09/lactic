# Plugin sandbox

Third-party plugin code runs here and nowhere else. Design: the modular UI design doc, "Security and UX review" (S1 to S4).

```
main thread                                 plugin worker (one per plugin)
PluginHost (host.ts)  ── load / call ──▶    worker.ts → worker-core.ts → SandboxRuntime (runtime.ts)
  trims input to approved groups                QuickJS in WebAssembly: plain JavaScript only,
  watchdog: kills a worker that hangs           no fetch, DOM, storage, timers, imports or Tauri
  crash / overrun counting, restart, off        interrupt at the tick budget, heap and stack limits
  validates output (validate.ts + SDK      ◀── result: the handler's output as a JSON string
  validateKit) before anything uses it
```

- **Plugin API (v1):** the bundle calls `lactic.register({ handlerName(input) { return { tree, metrics } } })` once. `input` is `{ metrics, now }` with only the metrics the rider approved, as numbers. Handlers are synchronous; promise work never runs.
- **Text:** manifest names, labels and descriptions, and every string a plugin returns, are refused if they hold hidden characters (`@shared/sdk` `hasHiddenText`): control and format characters, Unicode tag characters (invisible to the rider but read by AI models), variation selectors, fillers, separators, private-use and unassigned code points. Returned kit text may use the joiner and variation selectors emoji need; names may not.
- **Ride analyses:** manifest `contributes.analyses` (needs `rides`). `host.analyze(entry, ride, metrics)` runs one with `ANALYSIS_BUDGET` (2 s, 128 KB) on a saved ride, never during one; `ride-input.ts` cuts the ride to the grant (GPS only with `location`, at most 20,000 samples). `analyze.ts` runs each once per ride and package and stores the checked tree in `plugin_analyses`; kit adds `table` and `profile` for them.
- **Out:** `tree` is an SDK kit tree (`@shared/sdk` `validateKit`, plugin buttons only open their own detail). `metrics` are numbers or the manifest's fixed choices, never free text, filed as `plugin.<id>.<name>`.
- **Manifest:** `manifest.ts`. Strict; refuses internet, secrets, writes, unknown keys and names that look like Lactic.
- **Limits** (`protocol.ts` `DEFAULT_LIMITS`, `host.ts` `DEFAULT_POLICY`): 20 ms a tick, 250 ms to load, 16 MB heap, 64 KB stack, 32 KB output; worker killed 500 ms past the budget; off after 3 crashes or 5 overruns in a row. Calls never queue: a tick that arrives while the last is running gets "busy". A call that finishes but took longer than its budget (one long native step QuickJS can't interrupt) counts as a timeout, not a result.
- **Worker layer:** `spawn.ts` starts each worker from a one-line `blob:` module that imports the real script, so the app window's CSP covers the worker (a worker started from its own file gets only its file's headers, usually none). `lockdown.ts` then removes the worker's network, storage and worker APIs. Both only matter if code ever got out of QuickJS.
- **Tests:** `*.test.ts` run the real engine in Vitest with the hostile `fixtures/escape-plugin.js`. `selfcheck.ts` runs the same plugin through the real worker, plus `probe-worker.ts` (what escaped code could reach from a worker), and lists pass/fail: it's **Settings → Plugins → Sandbox check** (development and Preview builds only), and `node scripts/plugin-smoke/run.cjs` runs it in Chromium under the app's production CSP.
- **Previews:** `preview.ts` runs a plugin not yet added in its own host on a made-up rider and ride (`preview-sample.ts`, no GPS route) so the add screen can show what it draws. It never gets the rider's data, stores nothing, stops when the screen closes, and has its own allowance (`PREVIEW_LIMITS`: first 6 fields, 3 analyses, 12 s in all). It never runs during a ride. Everything it draws, ride fields included, sits in a plugin frame.
- **Coach drafts:** the built-in coach's `draft_plugin` (`coach-draft.ts`, guide in `coach-guide.ts`) packs its manifest and plain JavaScript into an ordinary `.lacticplugin`, checks it like a chosen file and runs it as a preview before the rider sees anything. The chat card (`draft-card.tsx`) opens the usual add or update screen with origin `lactic:coach`; the coach never adds, enables or updates a plugin, can only replace one it drafted, and the tools are never offered over MCP.
- **Phones:** Lactic runs plugins on the phone too. On iPhone only the plugins bundled with Lactic (by package hash) exist: `store.ts` `listPlugins` leaves out anything else the paired computer synced over, so it's never listed or run (App Store guideline 4.7). On Android those arrive too. Both add only catalog plugins, and synced ones stay off until approved on the phone (`plugin_grants` is per device). The phone never fetches plugin code from GitHub, and `store.ts` refuses any other origin there. Rows two devices can both write (`plugins`, `plugin_grants`, a ride's `plugin_analyses` and `plugin_values`) take `ids.ts` `stableId` ids so sync merges them.
- Not here yet: any network (never in v1).
