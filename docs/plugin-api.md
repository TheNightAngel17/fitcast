# FitCast overlay plugin API (apiVersion 1)

A **plugin pack** is a folder containing a `manifest.json` and one or more **components**. A component is a sandboxed web page that draws one thing (a gauge, a sparkline, a readout). FitCast renders each component to its own small transparent video, so a component only ever draws itself, never the whole frame.

The authoritative types and validation live in `app/src/shared/plugin-contract.ts`. FitCast's built-in components use this same contract, with no private hooks.

## The one hard rule: purity

**Your component's output must be a pure function of `t`.**

Given the same `init()` context and the same `t`, `renderFrame(t)` must paint exactly the same pixels, every time. That means:

- No CSS transitions or CSS animations.
- No `requestAnimationFrame` loops, `setInterval`, or `setTimeout` driving visuals.
- No `Date.now()`, `performance.now()`, or `Math.random()` affecting what is drawn.
- No animated GIFs/videos, and no fetching data at render time.

A sweeping needle is fine; it just has to be *computed* from `t`. The host captures a screenshot after `renderFrame(t)` resolves. Anything time-varying the host does not control makes identical renders produce different files, and a slow frame captures mid-animation.

Treat `renderFrame` as "draw frame `t` from scratch", not "advance the animation".

## Lifecycle

```
init(context)     // once, before any frame
renderFrame(t)    // once per frame; resolve (or return) when the frame is painted
```

Both may return a promise. `t` is **seconds since the start of the selected range** (so `t = 0` is the first frame), not ride-elapsed time. The ride time is `context.selection.start + t`.

Resolve `renderFrame` only after your DOM/canvas changes are in place. The host handles waiting for the browser to paint.

## The context

`init()` receives the whole ride, not a single sample, so you can draw a 30-second sparkline, a "max so far" readout, a lap counter, or an elevation profile with a moving dot.

| Field | Meaning |
|-------|---------|
| `samples` | Every `RideSample` of the ride, sorted by `elapsedSeconds`. Channels may be `null`. There can be real gaps (pauses). |
| `summary` | Ride summary stats (`avgPower`, `maxPower`, `normalizedPower`, ...). |
| `channels` | Which channels the ride actually has (`power`, `heartRate`, `cadence`, ...). Check before drawing one. |
| `selection` | `{ start, end }` of the rendered range, in ride elapsed seconds. |
| `ftp` | Rider's functional threshold power in watts. |
| `options` | Resolved option values (defaults overlaid with the user's overrides by the host's `resolveOptions()`; see below), keyed by option `key`. |
| `box` | `{ width, height }` of your pixel box. For `scale` this is the design size; for `responsive` the real output size. |
| `sampleAtElapsedSeconds(samples, s)` | The host's interpolating lookup. Returns the linearly interpolated sample at ride-elapsed second `s`, or `null` outside the ride. It is the same function FitCast's playback uses, so use it rather than writing your own interpolation. |

Example:

```js
let ctx;
export function init(context) { ctx = context; }
export function renderFrame(t) {
  const s = ctx.sampleAtElapsedSeconds(ctx.samples, ctx.selection.start + t);
  draw(s ? s.power : 0, ctx.options.maxWatts);
}
```

(How a page hands `init`/`renderFrame` to the host is defined by the loader, not this contract; the shapes above are what matter.)

## Sizing

The user sets each component's output size in the render grid, so you will be asked for sizes you never laid out at. Choose a mode in the manifest.

- **`"scale"`** (default): your page is laid out at `designWidth x designHeight`, and the host captures with `deviceScaleFactor = outputWidth / designWidth`. Text and vectors re-rasterize crisply and your layout cannot break, because the page only ever sees its design box. **Aspect is locked**: the grid takes a width and derives the height.
- **`"responsive"`**: your page is handed the real pixel box (`context.box`, and the viewport) and lays itself out. Both dimensions are free. You own looking correct at aspect ratios you never tried.

Prefer `scale` unless you really need to adapt your layout.

### Even dimensions

ProRes output requires even width and height. Sizes are rounded to the nearest even integer (ties round up), and the grid shows the adjustment instead of hiding it. With `scale`, a derived height such as 301 becomes 302 and the UI says so.

## Options

`options` is a **flat** list of user-editable values shown in the grid. Five scalar types:

| `type` | `default` | Extra fields |
|--------|-----------|--------------|
| `number` | a number | |
| `enum` | one of `choices` | `choices`: non-empty string array |
| `boolean` | `true`/`false` | |
| `color` | hex string `#rgb`, `#rrggbb` or `#rrggbbaa` | |
| `text` | a string | |

Every option has a `key` (unique within the component) and a `label`. There is no nesting, no conditional visibility and no cross-field validation. The host does not know what an option means; it passes the values to `init()` untouched, so validate and clamp them yourself.

There are deliberately no pack-level options. A themed pack repeats its accent colour on each component, so a row's configuration is always visible in one place.

## manifest.json

```json
{
  "apiVersion": 1,
  "id": "fitcast.basic-set-1",
  "name": "Basic Set 1",
  "version": "1.0.0",
  "components": [
    {
      "id": "power-gauge",
      "name": "Power Gauge",
      "entry": "power-gauge/index.html",
      "designWidth": 400,
      "designHeight": 400,
      "sizing": "scale",
      "defaultSuffix": "power",
      "options": [
        { "key": "maxWatts", "type": "number", "label": "Dial maximum (W)", "default": 800 },
        { "key": "accent", "type": "color", "label": "Accent", "default": "#00d4ff" }
      ]
    }
  ]
}
```

| Field | Notes |
|-------|-------|
| `apiVersion` | Required. FitCast refuses a manifest whose version it does not implement, with a message naming both versions. |
| `id`, `name`, `version` | Pack identity. `id` uses letters, digits, `.`, `_`, `-`. |
| `components[].id` | Unique within the pack. |
| `components[].entry` | Relative path to the HTML page. Must stay inside the pack folder (no `..`, no absolute paths). |
| `components[].designWidth` / `designHeight` | Positive numbers, CSS pixels. |
| `components[].sizing` | `"scale"` (default) or `"responsive"`. |
| `components[].defaultSuffix` | Pre-fills the row's output filename suffix; the user can override it. |
| `components[].options` | Optional; see above. |

Validation reports every problem it finds in one pass, so you can fix them together.
