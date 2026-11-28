# What Xert data does a `.fit` file already carry?

Research for [#64](https://github.com/TheNightAngel17/fitcast/issues/64), a child of the map
[#62](https://github.com/TheNightAngel17/fitcast/issues/62) (Xert data source for overlays).

**Verdict: a local `.fit` suffices for none of the wanted Xert values. Everything needs Xert
(API/export of Xert's analysis), fetched once and cached.** The only Xert-originated thing Xert's
own documentation says is written into a ride file is a *power-meter ID* used for account
registration, not any computed metric. Xert's downloadable activity files are explicitly the
original files, unchanged.

No Client ID, token or personal ride value appears below; observations of the user's account are
structure only.

---

## 1. What Xert says goes into a `.fit` file

| Question | Answer | Source |
|---|---|---|
| Does Xert re-export FIT files enriched with Xert metrics? | **No.** "Download My Data" gives each activity "in its original synced format" (`.fit` from Garmin/Wahoo/Zwift, `.tcx` from Strava, EBC "in their recorded format"); the files are "the same activity recordings your connected platforms sent to Xert, **unchanged by Xert**." | Xert KB, *Downloading Your Activity Files* |
| Does the Xert Garmin Connect IQ data field record MPA / XSS / focus / difficulty / XMB into the recording? | **Not documented.** The data-field catalogue (MPA & Power, XSS & XEP/Difficulty, Focus & Strain, Magic Buckets, Dashboard, TTE/TTR, Fat & Carbs) describes only on-screen display and settings. None mentions writing values to the FIT file. | Xert KB, *Xert Garmin Connect IQ Data Fields* |
| Does the data field write *anything* to the ride file? | **Yes, one documented item:** "The first time a data field sees a new meter, it adds the **meter's ID** to the ride file. When you save that ride and it syncs to Xert through Garmin Connect, Xert links the meter to your account." If the meter cannot be read (Bluetooth / none) a "backup key" is used instead. This is an identifier, not a metric. | Xert KB, *Registering Your Xert Connect IQ Data Fields* |
| Is that identifier a developer field or a custom message? | **Not stated.** Xert does not name the mechanism, field names, or message numbers. A developer field is the idiomatic Connect IQ route, but that is inference, not documented. | (gap) |
| Does Xert compute values server-side rather than on device? | Yes. Post-upload, Xert may update the signature and "recompute metrics like MPA, XSS, and Difficulty using the updated model"; device values are on-device estimates that can differ. Breakthrough confirmation is "after server analysis". So even a value recorded by a data field would be a pre-analysis estimate under the *starting* signature, not Xert's final numbers. | Xert KB, *How to Analyze an Activity Using MPA*; *Xert + Garmin Integration* |
| Xert EBC app recordings? | Included "in their recorded format"; the KB does not describe Xert-specific fields in them. | Xert KB, *Downloading Your Activity Files* |

Xert KB articles (Zendesk, `baronbiosys.zendesk.com/hc/en-us/articles/...`): Downloading Your Activity
Files `45157447486477`; Xert Garmin Connect IQ Data Fields `44509294728077`; Registering Your Xert
Connect IQ Data Fields `50470985588749`; How to Analyze an Activity Using MPA `44013941184013`;
Xert + Garmin Integration `43871047983629`. They were read through the connected Xert MCP's help
tool because the Zendesk host returns HTTP 403 to plain web fetches.

### Per-value verdict (does a local `.fit` carry it?)

| Wanted value | In a local `.fit`? | Why |
|---|---|---|
| MPA series | No | Computed from signature + fatigue model; not documented as recorded; server recomputes after upload |
| Fitness signature (TP/HIE/PP) | No | Lives in the Xert account; the data field *fetches* it from Xert over the phone |
| XSS (total / low-high-peak) | No | Computed; recomputed post-upload |
| Focus / specificity | No | Computed post-ride |
| Difficulty | No | Computed; server value may differ from on-device |
| Breakthrough markers | No | Confirmed only by server analysis; device alert is an estimate |
| XMB buckets / targets | No | Targets come from the Xert plan, fetched at ride start |

The one caveat: a Garmin-recorded file *may* contain developer fields from Xert (or other) data
fields. Xert's docs neither confirm nor rule this out for metrics. Settling it needs one real
Garmin-recorded file with an Xert field active (see section 5, item 3).

## 2. What the FIT SDK allows (so what *could* exist)

From Garmin's FIT protocol article (`developer.garmin.com/fit/articles/fit-protocol/fit_protocol.html`):

- "Developer Data ID messages are used to uniquely identify developer data field sources."
- "Field description messages define the meaning of data within a dev field" (name, base type, units).
- "Definition messages are extended to include additional Developer Field Definitions" when the
  Developer Data flag is set in the record header.
- "Custom messages may be defined in the manufacturer specific message range (0xFF00-0xFFFE)",
  which other applications will not understand.

So the *mechanism* exists for a Connect IQ data field to store per-record values; whether Xert uses
it for MPA etc. is the undocumented part.

## 3. What `fit-file-parser` would surface

Verified by reading installed source, `app/node_modules/fit-file-parser/dist/` (version **2.3.3**,
locked in `app/package-lock.json`; the `^2.1.0` in `app/package.json` resolves to it). Not run
against a Xert-produced file (none available).

- **Developer fields on known messages (e.g. `record`) are surfaced.** In `binary.js` `readRecord`,
  a definition message with the developer-data flag (`recordHeader & 32`) has its developer field
  definitions resolved against the earlier `field_description` message
  (`developerFields[devDataIndex][fieldNum]`). Each becomes a field named by `field_name`, with
  `scale`/`offset` applied, so it appears as `records[i].<field_name>`. With `force: true` (which
  the app sets in `app/src/shared/fit-parser.ts`), a developer field whose `field_description` is
  missing is silently skipped instead of throwing.
- **`developer_data_id` and `field_description` messages are surfaced** as
  `data.developer_data_ids` and `data.field_descriptions` (`fit-parser.js`, list mode), so a caller
  can enumerate which developer fields a file contains. This is the verification route.
- **Custom messages (manufacturer range 0xFF00-0xFFFE) are not surfaced.** `messages.js`
  `getFitMessage` returns an empty name for numbers absent from the generated profile, and the
  parse loop only stores recognised message types, so unknown messages are dropped. Fields not in
  the profile are likewise dropped (`field !== 'unknown'`). FitCast cannot read a custom Xert
  message through this library without patching or another parser.
- **FitCast discards developer fields today.** `buildRideData` in `app/src/shared/fit-parser.ts`
  copies only power, cadence, heart_rate, speed, altitude, distance, temperature; any developer
  field on `record` is parsed but not carried into `RideSample`. Using one would need an additive
  change there (compare `lap-markers-in-parsing.md`).

## 4. Structure of what Xert holds server-side (observed, no values)

Observed with the connected Xert MCP on one of the user's own activities, structure only. This is
that tool's view, not a statement of Xert's public API contract (other tickets under #62).

- `dose`: XSS total plus low/high/peak split, XEP, difficulty (number) and rating (label), focus
  (label), specificity (number) and rating, carbs, fat.
- `breakthrough`: whether it happened, medal, the moment (time, distance, power, MPA, energy used,
  heart-rate context) and `signature_before` (LTP, FTP, HIE, PP).
- `streams` (opt-in, resolution 1-60 s): `time`, **`mpa`**, `wexp`, `xssr`, plus `power`, `hr`,
  `cad`, `spd`, `alt`, `dist`, `lat`, `lng`. Per-second MPA exists on Xert's side and not in the
  source `.fit`.
- Some activities (Garmin-sourced) are reported "not available to this app" by the MCP; that is an
  access limit of that tool, not evidence about the file.

## 5. Answer and recommendations for #62

1. **Does a local `.fit` suffice for any wanted value? No.** MPA, signature, XSS, focus,
   difficulty, breakthroughs and XMB all come from Xert's analysis. The spec should treat the Xert
   data source as required for all of them, with the `.fit` supplying only the ride and the join
   key (start time / duration).
2. **Do not design around developer fields.** Even if a data field recorded some, they would be
   pre-analysis estimates under the starting signature, which Xert itself says differ from final
   values.
3. **Optional low-cost verification:** parse one real Garmin-recorded file that had an Xert data
   field active and list `developer_data_ids` / `field_descriptions`. If only a meter-ID-like field
   appears, this finding is confirmed empirically. Not done here (no such file; none committed, to
   keep personal data out of the repo).
4. The meter ID in the file is irrelevant to overlays; do not rely on it to match a ride to a Xert
   activity (start time plus duration is sturdier; a matching decision for #62).
