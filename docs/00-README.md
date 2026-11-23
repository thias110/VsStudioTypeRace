# TypeRacer data.typeracer.com - Reverse Engineering Notes

**Target:** `https://data.typeracer.com/` (the "Pit Stop" - stats / history / competitions site of TypeRacer).

**Purpose of this folder:** everything the next agent needs to build integrations against TypeRacer without re-doing the discovery work. Nothing here was scraped from third-party docs - every URL below was hit live and responses captured. Dates and game numbers in examples come from a real public profile (`joshua728`) so they can be re-run as-is to verify.

## Contents

| File | What's in it |
|---|---|
| `01-overview.md` | High level: how the site is organized, auth, hostnames, universes, user ids. |
| `02-json-api.md` | The two JSON endpoints: `/games` and `/users`. Full field reference, query params, limits, pagination strategy. |
| `03-html-endpoints.md` | Every scrape-worthy HTML page: profile, race_history, result, text_info, texts, competitions. Per-page: URL, query params, exact HTML selectors / markers to extract. |
| `04-typing-log.md` | The `TLv1` typing log format found on `/pit/result`. Keystroke-level replay, per-character ms timings, how to parse it. |
| `05-universes.md` | Full list of universes (play, lang_fr, dictionary, accuracy, anime, christmas, etc.) and how they affect endpoints. |
| `06-ideas.md` | What you can actually build from this surface - speed analytics, text difficulty, head-to-head, race replay, etc. Pointers to which endpoint feeds which feature. |
| `07-gotchas.md` | Rate limits, user agents, consent dialog, 404 vs 400 vs 200, content-type quirks. |
| `samples/` | Raw captured responses for every endpoint. Diff against these when the site changes. |

## Minimum you need to know

- Base: `https://data.typeracer.com`
- The only machine-friendly endpoints are `/games` and `/users`. Everything else is server-rendered HTML.
- User id format: `tr:<username>` (e.g. `tr:joshua728`) for the JSON API. For HTML pages use plain `<username>`.
- Universe parameter: `universe=play` is the default typing universe. Other universes are separate scoreboards (languages, themed subsets).
- Race / result id format: `|tr:<username>|<gameNumber>` (pipe-separated). URL-encode as `%7C`.
- No authentication is required for public data. Everything below works from a plain `fetch` with no cookies.

## Verify this doc is still accurate

Run `node scripts/smoke.js` (not written - up to you if you want it). Or just hit:

```
curl 'https://data.typeracer.com/users?id=tr:joshua728&universe=play'
curl 'https://data.typeracer.com/games?playerId=tr:joshua728&universe=play&n=5'
```

If both return JSON and the shape matches `02-json-api.md`, nothing has drifted.
