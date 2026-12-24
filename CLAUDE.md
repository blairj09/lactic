# Lactic

Open-source desktop app for structured cycling training (Tauri 2 + React, SQLite on the rider's computer). Landing page in `site/`. See `app/README.md` for how the app is built and run.

- Before pushing app changes, in `app/`: `npm run typecheck && npm run lint && npm test && npx vite build`, and `cargo check` in `app/src-tauri` when Rust changed.
- The engine (`app/web/lib/engine`) owns every number. The AI coach only reads engine outputs through tools and proposes changes; it never computes metrics.
- Keep `app/web/lib/engine`, `app/web/lib/fit`, `app/web/lib/scale/bodypod.ts`, `app/web/lib/ble/protocol.ts`, `app/web/lib/ble/power-match.ts`, `app/web/lib/sdk` and `app/web/lib/ride/` free of browser and Node APIs so they run anywhere and test in Vitest.
- Bluetooth goes through `navigator.bluetooth` (polyfilled in `app/src/bluetooth/` on the Rust core); GATT writes go through `SensorHub`'s queue, one operation at a time.
- Support riding with Zwift open: Lactic holds trainer control; Zwift only reads power, cadence and HR.
- The database schema (`app/src/db/schema.ts`) migrates additively on start: add tables and columns, never drop or rename. Every table has a UUID `id` and `updated_at` so sync can come later.
- Third-party plugin code runs only inside `app/src/plugins`' QuickJS worker sandbox (see its README); never `eval`, `new Function` or `import()` plugin code anywhere else, and validate everything a plugin returns before use.
- Secrets live in the OS keychain only. The UI sends `keychain:<name>` placeholders and Rust swaps in the real value.
- Rider-facing app changes add a plain-words line under **Next** in `app/whats-new.md` (the in-app "What's new"); skip CI, refactors and site changes. A release that bumps the version renames **Next** to that version.
- Keep the coach's map of the app current: a rider-facing change that adds a screen, setting, device or way to do something updates `app/web/lib/coach/app-guide.ts` in the same PR, so the coach can answer questions about it (`app-guide.test.ts` catches new Settings sections, blocks and experiments, and stale Settings paths).
- Keep `README.md` current: a PR that adds or changes a rider-facing feature, install method or platform updates the README in the same PR (short copy, no positional words like above/below). A version-bump release PR also checks the README against that release's `whats-new.md` lines and fixes anything missing or stale.
