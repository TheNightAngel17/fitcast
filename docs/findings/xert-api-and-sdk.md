# Xert API and SDK: auth and the data they expose

Research for [#63](https://github.com/TheNightAngel17/fitcast/issues/63), a child of the map
[#62](https://github.com/TheNightAngel17/fitcast/issues/62) ("Xert data source for overlays").

Sources (all first-party, fetched 2026-11-28):

- **API page** <https://www.xertonline.com/API.html> (cited below as *API.html*, version "2.1" content)
- **OpenAPI** <https://www.xertonline.com/openapi.yaml> (cited as *openapi.yaml*; per API.html it "describes every version 2 response in full")
- **SDK typings** <https://www.xertonline.com/sdk/v0/xert-sdk.d.ts> (cited as *xert-sdk.d.ts*)

No Client ID, token or ride data from the user's account appears here. Sample values quoted are Xert's
own documentation examples.

## Verdict

1. **Auth is easy and fits a desktop app.** A personal app (`xa_` Client ID, no secret) uses Authorization Code + PKCE with a
   loopback redirect. Access tokens last **1 hour**; the refresh token **rotates** on every refresh.
2. **Per-second MPA is exposed** (`streams.mpa`, W). **Fitness signature is exposed** (current, and per activity before/after).
3. **XSS, focus, difficulty, breakthrough and medal are exposed only as per-ride summary values**, not per-second series.
   The only other per-second Xert series are `wexp` (J) and `xssr` (XSS/h strain rate). Cumulative XSS per second is not
   returned; it is derivable by integrating `xssr`.
4. **XMB (Magic Buckets) bucket data per activity is not exposed.** The API has only a boolean `magic_buckets` flag per
   activity. Bucket guidance exists only in the real-time engine (live, not retrospective).
5. **No download of an activity's original/processed `.fit`.** FIT can only be uploaded. Listing and searching activities
   by date, place and rider is well supported.
6. **Big constraint: for third-party apps, rides that came from Garmin Connect or Strava are omitted from the API**
   (`data_use_notice`). Own-app and own-key tokens are exempt, so personal-first is unaffected.
7. **Rate limit for a personal app is 60/min, 1,000/h, and only 100/h for requests that include per-second data.**
   Fetch once and cache fits that design.

## 1. Auth model

### Credential types (API.html, "Getting credentials" and "Your own app")

| Kind | Identifier | Secret | For |
|---|---|---|---|
| Your own app (My App page) | `xa_...` Client ID | none (public client) | Your own data, app with screens. Ready at once, no request to Xert |
| Your own key and secret | `xk_...` / `xs_...` | yes | Scripts, own data, client credentials grant; **cannot** be used with the Authorization Code flow |
| Partner app | `client_id` (+ `client_secret` for server apps) | server apps only | Other riders connect; Xert reviews every app before it works |
| AI/MCP client | `dcr_...` | none | Self-registers via `POST /oauth/clients` (RFC 7591) |

### Personal app (what this feature would use)

From API.html "Your own app (My App)":

- **Only the owner** can connect it; its tokens only ever reach the owner's data (all of it, as a key and secret would).
- **Grant:** Authorization Code with **PKCE (S256) and `state` both required**. No secret.
- **Token lifetime:** access token **1 hour**. Refresh with `grant_type=refresh_token`; "the refresh_token, which changes on each
  refresh", so the stored refresh token must be replaced after every refresh (and a failed write loses the session).
- **Redirects:** default `http://localhost/callback` and `http://127.0.0.1/callback`, "which match on any port: an app on your own
  computer works as it is". Loopback is therefore the intended desktop path (matches the rule that loopback addresses match any
  port for no-secret apps; other redirect URIs must match exactly, including query string).
- **Scopes:** `profile`, `training:read`, `workouts:read`, `activities:read`, `calendar:read`, `activities:write`, `training:write`,
  `calendar:write`, `availability:write`, `fitness:write`, `plan:write`, `devices:write`, bounded by a preset chosen on the My App
  page. **Not** `activities:delete` or `strava:write`. For this feature `profile`, `training:read` and `activities:read` suffice
  (inference: scope-to-endpoint mapping is not tabulated; openapi.yaml gives a 403 `insufficient_scope` on mismatch).
- **Subscription:** needs a Xert subscription or trial, "as every app using scopes does"; otherwise 403 `subscription_required`.
- Shows under Integrations > Connected Apps (user can disconnect); deleting the app on My App stops it at once.
- Revocation: `POST /oauth/revoke` (RFC 7009).
- Endpoints: `/oauth/authorize`, `/oauth/token`, `/oauth/revoke` for all API versions; data under `/oauth/v2/`. Base
  `https://www.xertonline.com`.
- No-secret tokens "can only call the endpoints documented" in openapi.yaml; anything else is 403 `insufficient_scope`.

### What a partner app changes

- Must be registered (Integrations > Partner Apps) and **reviewed by Xert** before it has a working `client_id`; other riders can then connect.
- A desktop/browser/phone app still cannot keep a secret, so it is a PKCE public client too (`client_id` only). Server apps get a secret.
- Browser apps also register web origins (CORS).
- Standard tokens last 7 days vs 1 hour for no-secret apps, but that applies to secret-holding server apps only; a desktop partner
  app stays at 1 hour.
- Scopes can be added later only by emailing Xert.
- Rate limits and the data-use filter (section 4) apply to partner apps. The native C engine library is available to registered
  partner apps only (section 5).
- Terms add per-athlete obligations (delete data within 30 days of disconnect; use data only for the connected features).

## 2. Endpoints and data shapes

All `/oauth/v2/...`, snake_case, ISO 8601 dates, power W, HIE kJ, durations seconds, distance km (openapi.yaml header; API.html
"Version 2 endpoints").

### Fitness signature

- `GET /oauth/v2/training_info`: **current** signature `{ltp, ftp, hie, pp}` (ftp = threshold power W, hie kJ, pp W), training
  status, `target_xss`, `wotd`. `?sport=Cycling` selects a sport profile (404 `profile_not_found` if absent).
- Per activity, `summary.sig` is "the signature after the ride" and `summary.prev_sig` "the signature before it"
  (openapi.yaml `ActivitySummary`).
- `GET /oauth/v2/activity/{path}/signature` returns the signature the ride was analysed with (and `?extract=1` the one the ride
  alone shows). Field names are not given in the prose; check openapi.yaml before building.
- `GET /oauth/v2/fitness/history` (max 400 days) and `GET /oauth/v2/fitness/breakthroughs` give signature over time.

### Listing and fetching activities

- `GET /oauth/v2/activity` (`from`, `to` required): newest first, `limit` default 100 max 500, `cursor`/`next_cursor`,
  `updated_from`, `include_details=1` (adds `summary`, ranges of at most 31 days). Per item: `path`, `name`, `description`,
  `activity_type`, `start_date`, `end_date`, `distance` (km), `total_elevation_gain` (m), `tags`, `summary` (with include_details).
  Search filters: `starts_near`, `goes_through` (+`radius_km` 0.1-200, default 5), `with` (rider name), `group_rides`,
  `include_planned`, `include_hidden`.
- `GET /oauth/v2/activity/{path}`: `name`, `description`, `summary`, and with `include_session_data=1` `streams`
  (`resolution` 1-300, default 1).

### Per-second `streams` (openapi.yaml `Streams`)

One array per field, same length, "every `resolution` seconds", missing values null:

| Field | Unit | Notes |
|---|---|---|
| `time` | s from start | |
| `unix_time` | | |
| `power` | W | |
| `mpa` | W | **Maximal Power Available** |
| `wexp` | J | energy above threshold used and not yet recovered |
| `xssr` | XSS/h | strain rate |
| `hr`, `cad`, `spd`, `alt`, `dist`, `lat`, `lng` | bpm, rpm, unstated, m, unstated, | recorded channels |
| `target_power` | W | workout target when one was ridden |

Not in streams: cumulative XSS, focus, difficulty, breakthrough markers.

The older v1 `GET /oauth/activity/{path}` documents `session_data` with `power, unix_time (ms), mpa, cad, alt, hr, spd, tgt, lat, lng,
dist, tws, xds`; `tws` and `xds` are not defined in the docs (API.html states units are not given). v2 has no equivalent fields, so
do not plan on them.

A second route, `GET /oauth/v2/activity/{path}/analysis?include_streams=1&resolution=N` (1-60), returns streams `time, mpa, wexp, xssr`
always, plus recorded `power, hr, cad, spd, alt, dist, lat, lng` **only when `recorded_data` is true** (API.html: only for rides
recorded by Xert EBC or sent by Hammerhead). So `GET .../activity/{path}?include_session_data=1` is the path for MPA on arbitrary rides.

### Per-ride summary values (openapi.yaml `ActivitySummary`; also `analysis.dose`)

| Wanted value | Exposed as | Shape / unit |
|---|---|---|
| MPA | `streams.mpa` | per second, W |
| Fitness signature | `summary.sig`, `summary.prev_sig`, `training_info.signature` | `{ltp, ftp, hie (kJ), pp}` |
| XSS | `summary.xss` | `{total, low, high, peak}`, one value per ride (plus `xssr` series) |
| Focus | `summary.focus` (string, e.g. "Rouleur") and `summary.specificity`; `analysis.dose.focus` | **one value per ride** |
| Difficulty | `summary.difficulty` (XSS/h) and `summary.difficulty_rating` (e.g. "5 - Hard") | one value per ride |
| Breakthrough | `summary.breakthrough` (1 if yes), `summary.medal`; `analysis.breakthrough` `{happened, medal, at{time s, distance km, power W, mpa W, energy_used 0-1, heart_rate{...}}, signature_before}` | **marker is one moment**: `at.time` seconds into the ride |
| Account breakthroughs | `GET /oauth/v2/fitness/breakthroughs` | `path, name, start_date, medal, signature_before/after, change` |
| XMB buckets | `summary.magic_buckets` | **boolean only** ("ridden as a Magic Buckets day") |
| Other | `xep` (W), `total_work` (J), carbs/fat (g), `training_status`, `freshness`, `loads_before`, `data_source`, `device_info` | |

The v2 Daily Summary (`GET /oauth/v2/training/targets`) gives per-day XSS buckets `daily/completed/remaining` (low/high/peak) for a
date range of at most 31 days. That is bucket-level daily data, not per-ride bucket detail.

## 3. FIT download, listing and search

- **No endpoint returns an activity's original or processed `.fit`.** Searching openapi.yaml for `.fit`, download or original finds only
  the **upload** (`POST /oauth/v2/upload`, one `.FIT` per request, optional `name` and `external_id`; poll `GET /oauth/v2/upload/{path}`
  until `completed`, `duplicate` or `failed`) and `GET /oauth/v2/workout-download/{filename}` (workout-of-the-day ZWO/ERG files only).
  The `analysis` description says recorded data is returned only for Xert EBC or Hammerhead rides.
  *Absence-of-evidence caveat:* conclusion rests on the published spec and prose; I did not probe the live API.
- The nearest substitute is the per-second `streams` (power, hr, cad, spd, alt, dist, lat, lng), which can be re-synthesised, not the file.
- **For the later search feature**, listing/search is rich (date range, `updated_from` for incremental sync, tags, place and rider
  filters). Match a local `.fit` to an Xert `path` by `start_date` plus duration (inference; no file-hash matching exists).
  Rides uploaded by the user or by the app are returned; see the data-use filter next.

## 4. Rate limits, terms, caching

### Rate limits (API.html "Rate limits")

| Client | Per minute | Per hour | With `include_session_data=1` |
|---|---|---|---|
| Client key (`xk_`), own app (`xa_`) | 60 | 1,000 | **100 per hour** |
| `xert_public` demo | 10 | 60 | 10 per hour |

Counted per account and per client, each limit separately. Headers `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`;
429 with `Retry-After`. Xert's guidance: don't poll, use `from`/`updated_from`, cache completed activities. Every per-second fetch
also counts against the 100/h cap, so a bulk backfill of rides is capped at about 100 rides an hour.

### Data-use filter (important)

API.html: "For third-party applications, activities that reached Xert from Garmin Connect or Strava, or that another app sent, are
not included in the response ... Activities recorded with Xert EBC, received from Wahoo, Hammerhead Karoo or Zwift, uploaded by the
user themselves, or uploaded by your app are included ... A token obtained with your own client key and secret, or for your own app,
is not affected: it returns all of your activities." openapi.yaml repeats: "Licensed data from Garmin, Wahoo and Strava isn't
returned to third-party apps; responses that leave some out say so in `data_use_notice`." (The `/activity` list also carries
`unavailable_activities` counts for AI clients.) Consequence: a **personal** app sees everything; a **partner** app would miss
Garmin/Strava-sourced rides, which may be most rides, and the "search Xert activities" feature would degrade accordingly.

### Terms of use (API.html "Terms of use", a summary of the Xert API, SDK and MCP Terms; the full Terms page was not read)

- One app per set of credentials; a personal key is for your own data only.
- No resale, time-sharing, service bureau or pass-through access: don't re-expose the API, engine or results to other developers or apps.
- Don't use Xert data/results to train or evaluate AI models, or to build a model that copies Xert's.
- Use an athlete's data only for the features they connected the app for; **delete it within 30 days of disconnection**.
- The engine loads only from Xert's signed URL; don't copy, host or reverse engineer it.

Implications for #62: local per-ride caching is consistent with the guidance ("cache completed activities"); no explicit cache-TTL or
redistribution clause appears in the summary. Not stated, so treat as constraints to honour: the cache must be purged when the user
disconnects (within 30 days), and Xert-derived series should not be committed to the repo, bundled, or shared with other apps/users
(that would read as pass-through/redistribution). A rendered overlay video that embeds the user's own values is not addressed by the
summary; confirm against the full Terms before shipping anything beyond personal use.

## 5. SDK: what it adds, and Electron/Node fit

- **What it is:** the "real-time engine (SDK) preview, v0": an ES module with the model in WebAssembly. Feed it power once a second
  (`engine.push(t, watts)`), construct with the signature `new RideEngine(pp, ftp, hie)`, read `engine.metrics()`: `mpa`, `wexp`,
  `energyLeft`, `xss{total,low,high,peak}`, `xssr`, `difficulty`, `xep`, `carbs`, `fat`, `timeToExhaustion`, `timeToRecover`,
  `relativePower`, `focus` (seconds), `specificity` (0-1). Also `magicBuckets()` live guidance (states WARMUP/READY/INTERVAL/...,
  `target`, `challengeLevel`, interval counts) after `setDay`/`setTargets`, `WmsigEngine`, and `recoveryDays()`
  (xert-sdk.d.ts). It adds **no extra network data**: it is the same model run locally on samples you supply.
- **Relevance:** it can produce per-second MPA, cumulative XSS, **per-second focus and running difficulty**, which the REST API does
  not return as series, from a local `.fit`'s power plus a signature. That is the "compute locally" fallback in the map's fog; it is
  explicitly out of scope there, so this is recorded for the later decision, not recommended. Matching Xert's number exactly would
  need the signature the ride used (`summary.prev_sig`; inference).
- **Delivery:** served only to connected apps via `GET /oauth/v2/sdk` (any valid token, any scope) as a signed URL valid **10 minutes**,
  "ask again for each ride"; not to be copied or hosted, so it cannot be bundled or used offline. That conflicts with "a render never
  makes a network call" unless the engine is only used during the fetch/cache step.
- **Not an npm dependency in practice:** the docs say `npm install @xert/sdk` / `loadXert({ accessToken })`, but the public npm registry
  returns 404 for `@xert/sdk` (checked 2026-11-28). Treat the package as unavailable and use the signed-URL route.
- **Electron/Node:** the docs target browsers (CSP needs `'wasm-unsafe-eval'` plus the Xert origin in `script-src` and `connect-src`;
  CORS only for registered origins). They do **not** mention Node or Electron anywhere. A dynamic `import(url)` of a remote module
  would work in an Electron renderer (a browser context) if the CSP is relaxed, but whether it works in Node/main is **unverified**.
  The renderer's CSP and "origin registered for CORS" requirement (a personal app: "a browser app on localhost or 127.0.0.1 may call the
  API directly") need testing in a spike.
- **Native C library (preview):** Windows x64/arm64, Linux, macOS, iOS, Android. **Partner apps only**, needs a 30-day offline licence
  from `GET /oauth/v2/sdk/licence` (403 `forbidden` if the app isn't enabled). Not available to a personal app.

## Open items for later tickets

- The per-activity `.../signature` response field names (not in prose; read openapi.yaml `/oauth/v2/activity/{path}/signature`).
- Exact units of `spd` and `dist` streams (not stated in the schema; the list endpoint says distance km, analysis `dist` km).
- Whether `include_session_data` streams for a personal app include all rides uploaded from the user's own FIT (docs say user-uploaded are included).
- Live behaviour not probed: nothing here was run against the real API; every claim is from published documentation.
- Full Xert API, SDK and MCP Terms text (only the summary on API.html was read).
