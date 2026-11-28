# CLAUDE.md — FitCast App Reference

Technical reference for the Electron app itself — architecture decisions, environment setup, and the file map. See the repo root [`CLAUDE.md`](../CLAUDE.md) for the project overview, repository layout, and CHANGELOG.md conventions. All paths and commands below are relative to this directory (`app/`).

## Key Decisions

### .fit Parser: `fit-file-parser` (v2.1.0)
- **Why**: Well-maintained, handles developer fields and unknown message types gracefully, converts FIT epoch timestamps to JS Date objects automatically. `easy-fit` was considered but is less maintained and has rougher error handling.
- **Gap handling**: Forward-fill short gaps (≤5s), leave longer gaps. Everything keyed off `elapsedSeconds` from ride start.
- **Verified**: FIT epoch conversion produces sane dates (test asserts year 2000-2030). Tested against the real fixture file in `example-data/`.

### ANT+ Library: `incyclist-ant-plus` (real hardware + simulated fallback)
- **Hardware path**: `AntBroadcaster` opens `AntDevice` from `incyclist-ant-plus/lib/bindings`, configures three TX channels (power 0x0B, HR 0x78, cadence 0x7A), and sends real ANT+ broadcast payloads at 4Hz via `antDevice.write()`.
- **Simulated fallback**: If `AntDevice.open()` fails (no dongle, wrong driver), broadcaster automatically falls back to logging payloads at the correct cadence. This is never silent: `getStatus()` returns `simulated`, `fallbackReason` and `lastWriteError` (shape and `describeAntMode()` in `src/shared/ant-status.ts`, typed through preload), including a mid-run write failure such as a USB unplug. The ANT+ panel shows a red SIMULATED alert and the status bar is overridden with an error while simulated.
- **Device IDs**: Persisted in electron-store (editable in the ANT+ panel, locked while broadcasting) and read at broadcast start. Defaults: power=12345, HR=12346, cadence=12347. Rules live in `src/shared/settings-validation.ts`: integers 1–65535, all three distinct; `ant:setDeviceIds` and the renderer both reject violations, and `resolveAntDeviceIds()` maps any bad stored value back to the defaults (like `resolveRenderFormat()`).
- **Playback speed (1x/2x/5x/10x)**: Broadcast message cadence stays at spec (4 Hz wall-clock, drift-corrected scheduler unchanged); ride time advances at N x, so each tick samples further along the ride (`rideTimeAt()` in `src/shared/playback-clock.ts`). Accumulators/event counts are advanced per broadcast message (not per ride second), so they stay spec-consistent at any speed; receivers derive rpm/bpm/avg power from deltas, which are unaffected. Speed is passed via `startPlayback({ speed })`; unsupported values fall back to 1x.
- **Windows driver**: ANT USB-m Stick (VID=0x0fcf PID=0x1009) confirmed working with libusbK driver via Zadig. Use `node scripts/check-ant-device.mjs` to verify device is visible and openable.
- **Hardware validation scripts** (#59; definition in `docs/findings/ant-validated-broadcast.md`): `npm run test:hardware -- [--run smoke|long] [--scenario pairing|restart|subrange|all]` runs `scripts/hardware/run.ts` via vite-node. It is deliberately **not** part of `npm test` or CI, and refuses to run unless `FITCAST_HARDWARE=1` (PowerShell: `$env:FITCAST_HARDWARE=1`). It opens the real broadcast, aborts the run as INVALID if the broadcaster logs a simulation fallback or hardware write failure (override with `--allow-simulation` for plumbing checks only), plays each scenario's range, prompts the human to check each receiver (EBC + one independent receiver), records tick drift (writes on the power channel, vs the ideal 250 ms schedule) and writes `hardware-runs/<timestamp>/run.log` (gitignored). `smoke` = real fixture 93.7-110.1 min; `long` = deterministic synthetic ride (`src/shared/synthetic-ride.ts`: 2 h 5 min, 5 min power steps, varied cadence/HR, 30 s 0 W coasting every 10 min). `--dry-run` prints the plan with no dongle and no guard; `--max-seconds N` caps playback and `--yes` skips prompts (both mark the run partial/plumbing only). The receiver-side verdicts stay manual. Pure logic (drift, CLI parsing, guard, ranges) is in `src/shared/hardware-validation.ts`, unit-tested.
- **Broadcast payload format**: `Messages.broadcastData([channelNo, ...8 data bytes])` — channel number is the first byte of the payload array.
- **CSP in dev**: `webRequest.onHeadersReceived` CSP override is skipped in dev mode (when `ELECTRON_RENDERER_URL` is set) so Vite HMR works.

### Render Pipeline: Stubbed, per-component, plugin-driven
- **Current state**: The render button is wired but returns a "not implemented" stub. The pipeline is being rebuilt around per-component output — many small tightly-cropped files sharing a start point, each user-positioned in Premiere, produced by sandboxed plugin components rather than one full-frame overlay. See the grilling decision recorded on [#5](https://github.com/TheNightAngel17/fitcast/issues/5) and tickets #40–#46.
- **Capture host: Electron's own offscreen Chromium, not Puppeteer.** This corrects an earlier note here that said "headless Chromium (via Puppeteer)" — that reasoning ("Remotion bundles its own Chromium which conflicts with Electron's") applies to Puppeteer equally, since Puppeteer also downloads and bundles its own Chrome. Electron 33 already **is** Chromium 130; an offscreen `BrowserWindow` + `capturePage()` captures transparent frames with zero added install size and no new dependency. Verified in [#40](https://github.com/TheNightAngel17/fitcast/issues/40)'s spike (`docs/findings/offscreen-capture-spike.md`) — see that doc for two non-obvious things anyone touching this code needs to know:
  - **`capturePage()`'s raw bitmap is premultiplied alpha, not straight.** An explicit un-premultiply step (`straight = premultiplied * 255 / alpha`) is required before encoding; verified exact.
  - **Frame pacing needs a double-`requestAnimationFrame` signal from the page**, not the `paint` event's own bitmap argument (which goes stale after ~20 frames) and not `paint`-as-signal-then-`capturePage()` alone (an intermittent one-frame-behind race). Have the page's per-frame render function return a promise that resolves after two nested `requestAnimationFrame` calls, await that via `executeJavaScript`, then call `capturePage()`.
  - Also: close a finished offscreen window with `close()` and await its `closed` event, not `destroy()` — creating a new window immediately after `destroy()` races its teardown and the new window's `loadURL` fails.
- **ffmpeg**: Detected at runtime via `spawn('ffmpeg', ['-version'])`. Clear error surfaced if missing. Not bundled — user must install. Only gate the render on it for formats that actually encode — a PNG sequence doesn't.

### Output Format: ProRes 4444, or a PNG sequence
The format catalogue and the concrete ffmpeg invocation live in `src/shared/render-formats.ts`, shared by the renderer UI and the main process so both agree on what's on offer.

- **ProRes 4444 (`.mov`)** is the default: Premiere imports it natively on Windows and detects the alpha channel automatically. Encoded via `prores_ks -profile:v 4444 -pix_fmt yuva444p12le -alpha_bits 16 -vendor apl0`, reading PNG frames piped in on stdin. 12-bit because that is what ProRes 4444 stores natively; asking for 10-bit just makes ffmpeg promote it.
- **PNG sequence** is the escape hatch and the diagnostic — no encoder in the path, so if a render ever looks wrong, a sequence tells you immediately whether the fault is in the capture or the encode.
- **VP9 + alpha is deliberately absent.** Premiere cannot import WebM natively, and the usual third-party plugin writes alpha but cannot read it back, so a `.webm` render imports without its transparency. It was offered in the UI until the format decision was made; `resolveRenderFormat()` maps a stored `'vp9'` back to the default.
- **QuickTime Animation is also absent**: Premiere only accepts it without delta frames, and forcing all-intra to comply makes it roughly twice the size of ProRes. Apple has deprecated the codec besides.
- **Alpha stays straight (unpremultiplied)** end to end — that is what Premiere expects. Premultiplying anywhere in the chain haloes antialiased text, which is most of what the overlay is made of. Verified: RGBA frames spanning alpha 0–255 decode back out of the `.mov` at 0–255, with no explicit range flags needed. Note the capture side is *not* naturally straight — see the Render Pipeline section above.
- **Frame rate is a preset list of exact rationals**, not a number input, and it reaches ffmpeg as `30000/1001` rather than `29.97`. 30 and 29.97 drift 3.6 seconds apart over an hour, and cameras that display "30" overwhelmingly record the fractional rate — a free-text box invites exactly that mistake.
- **Sizing**: measured at 1080p on synthetic overlay content, ProRes 4444 runs ~6.5 GB/hour and a PNG sequence ~1.2 GB/hour. Cost scales with pixel count, so a 640×360 corner overlay is roughly a ninth of that. Quality tuning is not a useful size lever — a ProRes qscale sweep moved the total under 10%, because the alpha plane dominates.

### Timeline / Range Selection: hand-rolled SVG
- **Why not a chart library**: no charting dep is installed. Recharts' `Brush` can't do window-panning or Xert-style handles and needs heavy dark-theme restyling; uPlot is imperative DOM and awkward under React 18 StrictMode. Two hand-rolled SVGs cost ~450 lines and give full control.
- **Decimation, not raw plotting**: `decimateChannel()` buckets samples into one column per pixel keeping min/max/avg. The 4h fixture is 12,448 samples; the detail chart plots ~1,000 columns. The power envelope uses `max` so peaks survive (unit-tested against the fixture).
- **X is always `elapsedSeconds`, never sample index** — the parser leaves gaps >5s as real holes, so index-based plotting would compress pauses. `decimateChannel` emits `null` at those holes and the path breaks there.
- **Zone gradient**: colour depends only on the Y value, so a single vertical `<linearGradient>` with hard stops, clipped to the area path, reproduces the banding at zero per-column cost. It **must** be `gradientUnits="userSpaceOnUse"` — an objectBoundingBox gradient stretches to the path's own bounds and mis-colours any selection that doesn't reach the axis max.
- **Scroll-to-zoom is view-only**: the wheel over the detail chart narrows a *view window* inside the brushed selection and never touches the selection that render and playback use. Zoom anchors on the cursor, clamps to the selection (zooming out fully returns to it), and resets on double-click, the "Reset zoom" button, or any change to the brushed range. While zoomed the header shows a "Zoomed view" badge. Math is `zoomView`/`clampView`/`isZoomed` in `shared/timeline.ts`; the wheel listener is native (non-passive) so the page does not scroll.
- **FTP** is a persisted setting (default 250) driving the zones and the threshold line. Without it the chart falls back to a flat accent fill.

### Plugin Hosting (#42)
- Packs load from `resources/plugins/<id>/` (built-in, inside the asar when packaged) and `userData/plugins/<id>/` (user) through one code path; built-ins get no extra privilege and win id clashes.
- Served over the privileged `fitcast-plugin://<pack-id>/<path>` scheme (registered before ready in `registerPluginScheme()`). The handler in `plugin-host.ts` is the only place traversal is refused (URL parse, lexical check, then realpath check against symlinks). Pages get `PLUGIN_CSP` (no network beyond own files, no inline script/eval); the main window's CSP hook skips this scheme. Windows that load plugin pages must have no preload, `nodeIntegration: false`, `sandbox: true`.
- Invalid packs (bad JSON, contract errors, folder name != manifest id, missing/escaping entry, duplicate id) are listed with reasons, never skipped. IPC `plugins:list` / `plugins:reload` (preload `listPlugins` / `reloadPlugins`); scan runs at startup and on reload. No built-in pack ships yet (#16).

### Electron Architecture
- **electron-vite** for build tooling with Vite for both main and renderer
- `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`
- All IPC via `contextBridge.exposeInMainWorld` with explicit typed API (see `src/preload/index.ts`)
- CSP set via `webRequest.onHeadersReceived`
- File reads happen main-side; drag-and-drop passes path only

### Project Structure
- **electron-builder** for packaging, with `@electron/rebuild` for native module ABI compatibility

## Known Gaps / Unverified Assumptions

1. **ANT+ broadcasting entirely simulated** — no real USB hardware tested. Accumulator logic follows the ANT+ spec but is unverified against real receivers (EBC, Garmin, etc.)
2. **Render pipeline is a stub** — no actual video output yet. Needs the offscreen-Chromium capture + ffmpeg integration described above.
3. **OBS websocket integration** not started (stretch goal)
4. **Drift-corrected scheduler** implemented but untested over long durations (90+ min)
5. **Packaged-build settings persistence is only statically verified** — `electron-builder --dir` packages fine with no `extraResources` needed: `electron-store` (pure JS) and its deps are inside `app.asar`, and it writes to `userData` outside the asar. The unpacked exe was not launched, so a write/quit/relaunch round trip is still unconfirmed. See `docs/findings/packaged-settings-persistence.md`.
6. **ANT+ hardware**: Windows CI validates dependency installation and the production build, but real USB hardware and its Zadig driver setup remain unverified.
7. **`npm run lint` does not work** — the script exists but there is no ESLint config file in the repo. `npm run typecheck` works for JSX now, but still reports one pre-existing error in `fit-parser.ts:78` (`Buffer<ArrayBufferLike>` vs the `Buffer<ArrayBuffer>` that `fit-file-parser`'s types demand).
8. **Renderer components have almost no tests** — jsdom + React Testing Library are wired into vitest (see Environment / Setup) and proven by one smoke test (`StatusBar.test.tsx`), but the real component suite is not written yet. The timeline's chart math still lives in `src/shared/timeline.ts` for historical reasons; it no longer has to.

## Environment / Setup

- **Node**: v22 LTS (pinned in `.nvmrc`)
- **Install**: `npm install` (runs `electron-builder install-app-deps` via postinstall for native module rebuild)
- **Dev**: `npm run dev` — starts electron-vite dev server with hot reload
- **Test**: `npm test` — runs vitest. Files under `src/renderer/**` run in jsdom (via `environmentMatchGlobs` in `vitest.config.ts`) with React Testing Library and `@testing-library/jest-dom` matchers (registered in `vitest.setup.ts`, which also auto-cleans the DOM after each test); everything else (`src/shared/**`) stays on the `node` environment. Put component tests in a `__tests__/` folder beside the component and import `describe`/`it`/`expect` from `vitest` explicitly so `npm run typecheck` is happy (tsconfig does not include vitest globals).
- **Build**: `npm run build` — production build
- **Package**: `npm run package` — builds + packages with electron-builder

### ANT+ Dongle Setup (Windows)
The ANT+ USB stick requires a libusb-compatible driver. **Use libusbK** — it works with both FitCast (via `incyclist-ant-plus`) AND Zwift simultaneously, so no driver swapping needed.

Install using [Zadig](https://zadig.akeo.ie/):
1. Plug in ANT+ dongle
2. Run Zadig → Options → List All Devices
3. Select the ANT+ device (ANT USB-m Stick, VID=0x0fcf PID=0x1009)
4. Select driver: **libusbK (v3.1.0.0)**
5. Click "Replace Driver"

**Driver notes:**
- `libusbK` allows both Zwift and FitCast to use the dongle — no switching required
- `WinUSB` also works with FitCast but breaks Zwift
- The original Garmin/ANT driver (libusb0) works with Zwift but not FitCast

### ffmpeg
Not bundled. Install from https://ffmpeg.org/download.html and ensure it's on PATH. The app detects availability at runtime and shows a clear error if missing.

## File Map

| Path | What |
|------|------|
| `src/shared/ride-data.ts` | Core data model: `RideData`, `RideSample`, `sampleAtElapsedSeconds()` |
| `src/shared/fit-parser.ts` | `.fit` file parsing → `RideData` normalization |
| `src/shared/playback-clock.ts` | Pure playback time mapping: `rideTimeAt()`, `normalizeSpeed()`, `PLAYBACK_SPEEDS` |
| `src/shared/ant-status.ts` | Broadcaster status shape (`AntBroadcastState`) and `describeAntMode()` hardware-vs-simulated label logic |
| `src/shared/settings-validation.ts` | Pure validation/fallback for ANT+ device IDs and the render output folder (`validateOutputDir` takes an fs probe from main) |
| `src/shared/render-settings.ts` | Pure sanitize/resolve/validate for persisted render settings (#17): global `baseName`/`codec`/`fps`, `resolution` as new-row default width, and the `rows` array (`{ pluginId, componentId, width, height, suffix, options }`); suffix uniqueness validation |
| `src/shared/timeline.ts` | Pure chart math: `decimateChannel()`, `channelExtent()`, `clampSelection()`, `zoomView()`, `clampView()`, `niceCeiling()`, `zoneColorForValue()` |
| `src/shared/render-formats.ts` | Output format catalogue, frame-rate presets, dimension validation, and the ffmpeg argv |
| `src/shared/plugin-contract.ts` | Overlay plugin contract (#41): manifest/context types, `validateManifest()`, `roundToEven()`, `resolveOutputSize()`. Author docs: `docs/plugin-api.md` |
| `src/shared/plugin-discovery.ts` | Pure plugin-pack model (#42): `DiscoveredPack`, `parsePluginUrl()`, `evaluateManifestText()`, `enforceUniquePackIds()`, `resolveComponent()` (unresolved rows keep their ids) |
| `src/main/plugins/plugin-loader.ts` | Electron-free pack scanning over an injected `PluginFs`; `resolveInsidePack()` traversal guard |
| `src/main/plugins/plugin-host.ts` | `PluginHost` (roots, reload), `fitcast-plugin://` scheme registration + the single protocol handler, `PLUGIN_CSP` |
| `src/shared/synthetic-ride.ts` | Deterministic 2 h+ synthetic ride (`generateSyntheticRide()`, `expectedAt()`) for the long hardware run |
| `src/shared/hardware-validation.ts` | Pure helpers for the hardware scripts: tick-drift stats, CLI parsing, `FITCAST_HARDWARE` guard, scenario ranges, receiver checklist |
| `scripts/hardware/run.ts` | Human-driven ANT+ validation walk-through (`npm run test:hardware`) |
| `src/shared/__tests__/` | Unit tests for data model, parser, and timeline math |
| `src/renderer/src/components/__tests__/` | Renderer component tests (jsdom + RTL); currently a single `StatusBar` smoke test |
| `vitest.config.ts` / `vitest.setup.ts` | Test config (per-glob environment) and jest-dom/cleanup setup |
| `src/main/index.ts` | Electron main process, IPC handlers, window creation |
| `src/main/ant-broadcaster.ts` | ANT+ broadcast logic (simulated mode) with proper accumulators |
| `src/main/ffmpeg-check.ts` | Runtime ffmpeg detection |
| `src/main/settings.ts` | Persistent settings via electron-store |
| `src/preload/index.ts` | Secure `contextBridge` API surface |
| `src/renderer/src/App.tsx` | Root React component — owns `rideData`, the timeline `selection`, and the ANT+ status poll |
| `src/renderer/src/styles/timeline.css` | Timeline styling (imported by `RideTimeline.tsx`) |
| `src/renderer/src/components/FileDropZone.tsx` | Drag-and-drop .fit file input |
| `src/renderer/src/components/RideSummaryPanel.tsx` | Parsed ride data preview |
| `src/renderer/src/components/timeline/RideTimeline.tsx` | Timeline card: FTP input, range readout, composes both charts |
| `src/renderer/src/components/timeline/OverviewTrack.tsx` | Full-ride power minimap + the two-handle brush (all pointer/keyboard interaction) |
| `src/renderer/src/components/timeline/DetailChart.tsx` | Power (zone-filled, left axis) + heart rate (right axis) for the selected range |
| `src/renderer/src/components/timeline/paths.ts` | SVG path builders that break at recording gaps |
| `src/renderer/src/components/timeline/useElementWidth.ts` | `ResizeObserver` width hook |
| `src/renderer/src/components/RenderPanel.tsx` | Render configuration & trigger (range comes from the timeline) |
| `src/renderer/src/components/AntPanel.tsx` | ANT+ broadcast & playback controls (range comes from the timeline; status is a prop) |
| `src/renderer/src/components/StatusBar.tsx` | Status bar with colored messages |
| `electron.vite.config.ts` | electron-vite configuration |
| `example-data/` | Real .fit fixture file for testing |

## Suggested Next Steps (prioritized)

1. **Implement render pipeline**: offscreen-Chromium frame capture (#40's findings) → the encoder settled in `src/shared/render-formats.ts`, driven through the plugin contract (#41) rather than a single hardcoded overlay. Wire progress reporting back to UI (#13).
2. **Real ANT+ broadcasting**: Install `incyclist-ant-plus`, wire up real USB stick connection using the existing accumulator logic. Test against EBC.
3. **Built-in component pack**: design and build the components a modder's plugin API is measured against (#16) — power gauge, HR zone bar, cadence, etc., each rendered independently rather than composited into one overlay.
4. **OBS websocket integration**: `obs-websocket-js` for auto-start/stop recording sync.
5. **Settings persistence**: Device IDs and output dir are wired (the output folder is re-checked for existence/writability on load, on pick, and in `render:start`). Render settings are persisted too: `getRenderSettings()`/`setRenderSettings()` (IPC `settings:getRender`/`settings:setRender`) resolve everything through `src/shared/render-settings.ts` � bad stored values fall back to defaults, a stored `'vp9'` becomes the default format, and rows with unresolvable pluginId/componentId are preserved (shown unresolved by the grid, #42/#43), never dropped. `resolution` is only the default width for a new row. The grid UI itself is #43; `RenderPanel` still drives a single output from local state.
6. **Error state polish**: Better UI error modals for dongle-not-found, driver-not-claimed, etc.
7. **Playback speed multiplier**: Nice-to-have for faster testing.
8. **Timeline extras**: extra channels (cadence/elevation), and snapping the brush to lap markers.
