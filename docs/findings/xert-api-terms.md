# Xert API Terms: caching, retention and display of athlete data

Research for [#70](https://github.com/TheNightAngel17/fitcast/issues/70), a child of the map
[#62](https://github.com/TheNightAngel17/fitcast/issues/62) ("Xert data source for overlays"). Follows
`docs/findings/xert-api-and-sdk.md` (branch `research/xert-api-and-sdk`), which read only the summary on API.html.

Source (first-party, fetched 2026-11-28): **Xert API, SDK and MCP Terms**, "Last updated: November 25, 2026",
<https://www.xertonline.com/legal/api> (linked from the "Terms of use" section of <https://www.xertonline.com/API.html>).
This is the full text; every quote below is verbatim from it, cited by clause number. Clause 18.1 says Xert may change
the terms by posting a revision, so re-check the date before relying on this.

**Not read:** the Xert *Terms of Service* and *Privacy Policy* (the API Terms say they "add to" the Terms of Service, "which also
apply to you", with the API Terms prevailing on a conflict about the Developer Materials). Anything those add is not covered here.

No Client ID, token or personal ride data appears in this file.

## Verdict (what the clauses say, with gaps stated)

1. **There is no cache lifetime or cache-location clause.** The only storage rule is 5.7: store "while the Athlete remains connected ... to the extent
   your features need it", keep it "reasonably current", reflect deletions/corrections made in Xert "within 7 days". Nothing says where a cache may live.
2. **Deletion is 30 days from the earliest of four triggers** (5.8), and covers "copies, backups and derived data from which the Athlete could be identified".
   "Deletion" is not otherwise defined.
3. **Rendering Xert values into a video is not addressed by name.** Display is licensed to "the Athlete it relates to" (2.1(c)); showing to others needs the
   Athlete's express, reversible choice (5.4); resale/pass-through (4.1-4.3) is about access to the materials or outputs. Attribution (10.3) applies "where your
   Application displays Xert Outputs". Whether a published video is "display" or "disclosure" is **not settled by the text**; see section 3.
4. **The Terms do not define a "personal app" (`xa_`).** They define only the **Personal Key** (2.2). Differences are stated per clause below, and where the
   Terms are silent about the `xa_` app that is said plainly.

## 1. Caching and retention

### Storage (5.7)

> 5.7 Storage. You may store Athlete Data while the Athlete remains connected to your Application, to the extent your features need it. You will keep stored data reasonably current, and will reflect a deletion or correction made in Xert within 7 days of the next time you could have learned of it.

Related limits on what may be requested and kept:

> 5.1 ... only to provide the features that you described to the Athlete. You will ask only for the scopes those features need.

> 4.9 ... Request data you do not need for a feature you provide.

Definitions that decide what the storage clause covers:

> Xert Data means all data you receive through the Developer Materials, including Athlete Data and Xert Outputs.
> Athlete Data means Xert Data that relates to an identifiable Athlete.
> Xert Outputs means values, recommendations and content produced by Xert's models, whether returned by the API or computed by the SDK. Examples are fitness signatures, Maximal Power Available (MPA), Xert Strain Score (XSS), focus and specificity, training status, training plans, workout recommendations, Magic Buckets guidance and signature test results.

Gaps, stated plainly:

- **No cache TTL, no maximum age, no "re-fetch every N days" rule.** 5.7 only requires "reasonably current" and a 7-day reflection of Xert-side deletions/corrections.
  The "7 days of the next time you could have learned of it" wording ties that duty to when the app next talks to Xert, so an app that never goes online has nothing to reflect (inference).
- **No clause says where a cache may or may not live** (local disk, user machine, cloud, repo). The only location-related rules are security (8.1) and service providers (5.6, for hosting "your Application").
- **8.1 applies to "Credentials and Xert Data"**: "safeguards appropriate to their sensitivity and no weaker than accepted industry practice. These include encryption in transit and at rest, access controls and logging." A plain-text local cache is not addressed explicitly; the clause names encryption at rest.
- Whether Xert Outputs are "Athlete Data" for 5.7/5.8 depends on being identifiable; a series on a user's own machine tied to their account is plausibly identifiable (inference).

### Only the SDK has an explicit caching rule (4.4)

> 4.4 Copying the engine. ... Host, mirror or cache the SDK other than the browser's ordinary temporary caching, or load it from anywhere other than the address we provide. Bundle or redistribute the SDK with your Application, except by depending on the @xert/sdk package as published by Xert.

This is about the engine, not athlete data. It confirms the earlier finding that the engine cannot be stored for offline use.

### Deletion (5.8) and what counts as deletion

> 5.8 Deletion. You will delete an Athlete's Athlete Data, including copies, backups and derived data from which the Athlete could be identified, within 30 days after the earliest of: the Athlete revoking your access; the Athlete or Xert asking you to; the Athlete's Xert account closing; and these API Terms ending. On request you will confirm the deletion to us in writing. You may keep what the law requires you to keep, for as long as it requires, and for no other use.

- Triggers (earliest of): Athlete revokes access; Athlete or Xert asks; Xert account closes; the API Terms end.
- Scope: "copies, backups and derived data from which the Athlete could be identified". "Delete" is **not defined** beyond this; no erasure standard is given.
- "Derived data" is limited to data "from which the Athlete could be identified"; derived data that is not identifiable is not caught by 5.8's wording (inference; 5.3 and 6.1 still apply to all Xert Data).
- Deletion can be requested to be confirmed "in writing".
- Survives termination: 14.4 "you will delete Xert Data as clause 5.8 requires. Clauses 4, 5.3, 5.8, 6.1, 12, 13, 15, 16, 17 and 18 continue to apply."
- Also 5.10: if the Athlete asks "to access, correct, export or delete their data, you will respond as the law requires."

## 2. Resale, pass-through, no-added-value

> 4.1 Resale and service bureau. Sell, resell, rent, lease, lend, sublicense, distribute, syndicate or otherwise transfer the Developer Materials or access to them. Make the Developer Materials or Xert Outputs available on a time-sharing, service bureau, outsourcing, hosted or managed-service basis, or otherwise use them to process data for, or for the benefit of, anyone other than an Athlete using your Application.

> 4.2 Pass-through access. Operate a proxy, gateway, aggregator, integration platform, abstraction layer, software development kit, MCP server, agent tool or similar mechanism that re-exposes the Developer Materials or Xert Data to other developers, applications or services. Build an Application whose main purpose is to give third parties access to the Developer Materials through your Credentials or infrastructure.

> 4.3 No added value. Offer an Application that only passes Xert Data or Xert Outputs through to its users without material functionality of its own. You may charge your users for an Application that does add its own functionality. You may not charge specifically for access to Xert Data or Xert Outputs.

> 5.3 No sale. You will not sell, license, rent or trade Xert Data, or share it for consideration of any kind, whether or not the Athlete consents, and whether or not it has been aggregated or de-identified.

Related restrictions that touch a data-source feature:

> 4.5 Reverse engineering. ... Attempt to derive, extract, reconstruct or approximate the algorithms, models, parameters or coefficients behind any Xert Output, including by systematic querying, sampling or analysis of inputs and outputs.

> 4.6 Competing models. Use the Developer Materials or Xert Outputs to develop, train, calibrate, validate or improve any model, algorithm, product or service that produces fitness signatures, power-duration estimates, strain or training-load scores, training plans or workout recommendations, or that otherwise replicates or substitutes for a function of the Xert service.

> 4.8 Running the SDK for non-Athletes. Run the SDK for a person who is not an Athlete, or supply it with a fitness signature that was not obtained from Xert for that Athlete or measured by the SDK itself for that Athlete.

> 7.2 You will not try to obtain withheld Licensed Data through the Developer Materials by another route, or infer or reconstruct it from Xert Outputs.

> 4.7 Benchmarking. Publish or disclose benchmarks, performance tests or comparative analyses of the Developer Materials or Xert Outputs without Xert's written consent.

Plain reading for FitCast (inference, not a Xert statement): an app that overlays Xert values on a user's own ride has its own functionality (video rendering), which 4.3 expressly allows,
and charging for it is allowed so long as the charge is not "specifically for access to Xert Data or Xert Outputs". Things to keep out of scope: re-exposing Xert data to other developers or apps (4.2),
and computing MPA/XSS/focus ourselves from power data (4.5 "approximate", 4.6; 4.8 permits the SDK only with a signature Xert supplied or the SDK itself measured).

## 3. Is rendering Xert values into a published video "display" or "pass-through"?

The Terms never mention video, rendering, export, streaming or publishing. The relevant clauses:

> 2.1 Grant. ... (c) display Xert Data to the Athlete it relates to, as these API Terms permit.

> 5.2 Purpose limit. You will use Athlete Data only to provide your Application's features to that Athlete. You will not use it for advertising or marketing, build profiles for sale, combine it with other data to identify or track a person, or disclose it to anyone other than the Athlete, except to your service providers under clause 5.6 or as the Athlete expressly directs.

> 5.4 Display to others. You may show an Athlete's Xert Data to another person (for example a coach, a team or a leaderboard) only where the Athlete has expressly chosen that sharing in your Application and can reverse it.

> 10.3 Where your Application displays Xert Outputs, you will attribute them to Xert, and will use Xert's names for them (such as MPA and XSS) only for values that Xert produced.

> 10.5 ... You may state accurately that your Application works with Xert, and you may use "MPA" to label a value that Xert calculated, but not a value that you or an AI System calculated or estimated.

> 4.12 Notices. Remove or obscure any proprietary notice, or misrepresent the source of Xert Outputs.

> 6.4 Accuracy. ... You will make clear to Athletes which values come from Xert and which are generated or estimated by your Application.

What the text supports and what it leaves open:

- **Supported by the text:** the Athlete seeing their own Xert values in the app (2.1(c)); disclosure "as the Athlete expressly directs" (5.2); showing to others where the Athlete "has expressly chosen that sharing in your Application and can reverse it" (5.4).
- **Not settled by the text:** a published video is a persistent copy, so "can reverse it" (5.4) cannot be honoured once the video is shared, and 5.8 deletion applies to "copies" of Athlete Data. The Terms do not say whether overlay pixels burned into a video
  are "Athlete Data", a "copy", or "derived data". Whether the video is "display ... to the Athlete" (they made it) or "disclose it to anyone other than the Athlete" (they publish it) is not decided by any clause. **Treat as an open question for Xert** (contacts in the Terms: `support@xertonline.com` per 8.2; `legal@baronbiosys.com` per 18.8).
- **Likely safe reading (inference):** the Athlete who renders and publishes their own ride is the one who "expressly directs" the disclosure (5.2), and the video is output of the Athlete's own use, not access to the Developer Materials by a third party (4.1-4.2).
  A design that follows the text regardless: make the Athlete's choice to render explicit, label overlay values as from Xert (10.3), use "MPA"/"XSS" labels only for Xert-computed values (10.5), and never draw an estimate under an Xert name.

## 4. Personal versus partner apps

The Terms name only these credential kinds: **Personal Key** (2.2), "Credentials" in general (3.2-3.4) and the "public-client flow" (3.2). The `xa_` personal *app* from API.html is **not mentioned**; do not assume it is the same as a Personal Key.

| Topic | Clause text | Difference |
|---|---|---|
| Who may use it | 2.2: "A Personal Key is licensed only to the account holder who created it, only to access that person's own Xert account, and only for their own personal or internal use. You may not use a Personal Key to operate a product or service for other people." | Personal Key: own account, own personal/internal use only. A distributed FitCast used by others cannot ride on one person's Personal Key. |
| Secrets in distributed software | 3.2: "You may not share, sell, transfer or publish them, or embed a secret in software that is distributed to end users. Applications that cannot keep a secret must use the public-client flow we document." | Anything shipped to end users must be a public client (no embedded secret). Consistent with the map's "nothing secret is committed or bundled". |
| One app per credential | 3.3: "Each set of Credentials is for one Application. You may not use one set for more than one application or service, or let another developer use them." | Applies to all. |
| Registration / review | 3.1 (accurate info incl. redirect addresses and "the address of its privacy policy"); 3.5: "We may refuse registration, limit the scopes available to an Application, or require review before an Application may request certain scopes." | Registration obligations are framed for registered Applications; a Personal Key owner is not described as registering. |
| Privacy policy | 5.5: "You will publish a clear and accurate privacy policy that explains what you collect through the Developer Materials, how you use it and with whom you share it." | Stated for "you" generally; no exemption for own-data use is written (inference: largely moot when the data is your own). |
| Athlete obligations (5.1-5.10) | Phrased around an "Athlete" who "has authorized your Application". | Fully relevant to a partner app serving other riders. For one person on their own account, Athlete and operator coincide (inference). |
| Data from other services | 7.1: "Xert may withhold, filter or limit Licensed Data for your Application, and may change this at any time without notice." 7.2 bars getting it "by another route, or infer or reconstruct it from Xert Outputs." | Matches API.html's data-use filter. Whether a personal `xa_` app is exempt is stated only on API.html, not in these Terms. |
| MCP server | 6.5: "provided for an Athlete's personal use of their own account through an AI assistant they have chosen. It may not be used to build a commercial service, to serve multiple people through one connection, or to extract Xert Data in bulk." | Relevant only if the MCP were a data route; not for FitCast's API path. |
| Limits | 9.1: "We set and may change rate limits and other usage limits." 9.3: Xert may ask for "a description of how it uses, stores and discloses Xert Data." | The 60/min, 1,000/h, 100/h numbers are on API.html, not in these Terms. |
| Fees | 11: "currently provided without charge. We may introduce fees ... on at least 30 days' notice." | All. |
| Preview/v0 | 9.4: "Versions marked preview, beta or v0 may change or end without notice." | The SDK is v0: no stability promise. |

The Terms give a partner no longer cache lifetime or different deletion rule; 5.7 and 5.8 are identical for everyone.

## 5. Other clauses a spec should know about

- **Acceptance** happens by doing any of: "generate an API secret; ask us to register an application; register a client with our authorization server; install or load the SDK; or call the API or the MCP Server."
- **Brand** (10.2): "You will not use 'Xert' or any confusingly similar name in the name, icon or domain of your Application"; 10.5 adds "package name" and "social media handle". "Works with Xert" / "connect to Xert" are permitted. "FitCast" is unaffected; avoid "xert" in package, repo or plugin names.
- **Credentials** (3.2, 8.1): never publish; protect with "encryption in transit and at rest, access controls and logging". 8.2: notify Xert "within 48 hours" of unauthorized access to Credentials or Xert Data.
- **AI** (6.1): no use of Xert Data to "train, pre-train, fine-tune, distil, calibrate, evaluate or benchmark any AI System"; 6.2 allows passing an Athlete's data to an AI System for that Athlete's own request if told and the operator is barred from training on it.
- **No warranty** (15): "Xert Outputs are estimates produced by models. They are not medical advice, and you will not present them as such."
- **Termination** (14.3): "We may suspend or revoke your Credentials, limit your access, or end these API Terms at any time, with or without cause and with or without notice." A cache design should tolerate access disappearing.

## Open questions (not answered by the text)

1. Is a rendered video (with Xert values drawn as pixels) "Athlete Data" or a "copy" for 5.8, and is publishing it a disclosure under 5.2/5.4? **Ask Xert.**
2. Does the personal `xa_` app fall under the Personal Key clause (2.2) or under the "Application"/Athlete clauses? The Terms are silent on `xa_`.
3. What does "delete" require (no standard given)? Is an encrypted-at-rest cache expected?
4. Does the data-use filter exemption for a personal app (API.html) have a clause in these Terms? None found.
5. The Terms of Service and Privacy Policy were not read.
