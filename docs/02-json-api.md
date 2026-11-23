# JSON API - `/users` and `/games`

Both endpoints are GET only, return JSON (served with the wrong `Content-Type`, still parseable), no auth, no cookies needed.

---

## `GET /users` - user profile summary

### URL

```
https://data.typeracer.com/users?id=tr:<username>&universe=<u>
```

### Query parameters

| Param | Required | Example | Notes |
|---|---|---|---|
| `id` | yes | `tr:joshua728` | Must include the `tr:` prefix. Unknown user returns 404 or empty. |
| `universe` | yes in practice | `play` | Omit and you get the `play` universe. Pass `lang_fr`, `dictionary`, etc. to get per-universe stats. |

### Response (live example, `joshua728` / `play`)

```json
{
  "id": "tr:joshua728",
  "name": "",
  "tstats": {
    "level": "L6",
    "wpm": 199.72947696649638,
    "points": 4678560.848968193,
    "cg": 32710,
    "recentScores": [
      215.73033142089844, 215.312255859375, 208.47576904296875,
      229.77845764160156, 202.3318328857422,  200.83197021484375,
      233.57664489746094, 206.8527069091797,  212.9300994873047,
      242.4242401123047
    ],
    "bestGameWpm": 376.3066101074219,
    "recentAvgWpm": 216.82443084716797,
    "certWpm": 295.0191570881226,
    "gamesWon": 29321,
    "disqualified": false
  },
  "country": "us",
  "countryManual": false,
  "premium": true,
  "premiumTier": "premium",
  "hasPic": true,
  "avatar": "premium-drag-fire.svg",
  "private": false
}
```

### Field reference

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Canonical id, `tr:<username>`. |
| `name` | string | Display name. Often empty (users rarely set it). |
| `tstats` | object | **T**yperacer **stats** for this universe. |
| `tstats.level` | string | Skill tier (`L1`..`L6` / `L7`?). `L6` = top tier (Megaracer). |
| `tstats.wpm` | float | Lifetime average WPM in this universe. |
| `tstats.points` | float | Lifetime points. |
| `tstats.cg` | int | **C**ompleted **g**ames count in this universe. Same as race count. |
| `tstats.recentScores` | float[] | Last 10 race WPMs, newest first. |
| `tstats.bestGameWpm` | float | Best single-race WPM ever in this universe. |
| `tstats.recentAvgWpm` | float | Average of `recentScores`. |
| `tstats.certWpm` | float | Typing certificate WPM (from the standalone test, not a race). |
| `tstats.gamesWon` | int | Number of multiplayer races finished 1st. |
| `tstats.disqualified` | bool | True if DQ'd (anti-cheat). |
| `country` | string | ISO country code (`us`, `fr`, `ph`, …). |
| `countryManual` | bool | User set the flag manually (vs geoip). |
| `premium` | bool | Paid account. |
| `premiumTier` | string | `core`, `premium`, `ultimate`, or missing. |
| `hasPic` | bool | Has a custom profile picture. |
| `avatar` | string | Avatar filename, served under `/public/images/avatars/<avatar>`. |
| `private` | bool | Profile is set to private. If true, race data is hidden. |

If `universe` is one the user never raced in, `tstats` is all-zero but the user is still found:

```json
{"id":"tr:joshua728","name":"","tstats":{"level":"L3","wpm":0.0,"points":0.0,"cg":0,"recentScores":[],...},"country":"us","countryManual":false,"premium":true,...}
```

---

## `GET /games` - race history list

### URL

```
https://data.typeracer.com/games?playerId=tr:<username>&universe=<u>&n=<int>
```

### Query parameters

| Param | Required | Example | Notes |
|---|---|---|---|
| `playerId` | yes | `tr:joshua728` | `tr:` prefix required. |
| `universe` | yes in practice | `play` | Same universes as `/users`. Unknown → 404. |
| `n` | yes | `100` | Number of races to return, **newest first**. **Hard cap around 100** - passing `n=500` or `n=1000` returns the same 100 rows. |
| `startDate` | optional | `1700000000` | Unix seconds. Return races before this timestamp. Lets you page backward in time. |
| `startGameNumber` | optional | `32700` | Return races with `gn <= startGameNumber`. Alternative paging key. |

Only one of `startDate` / `startGameNumber` needed per page. In practice `startGameNumber = last_gn_in_page - 1` is the cleanest pagination.

### Response

An array of race entries, newest first:

```json
[
  {"tid":3622315,"sl":"L6","wpm":242.42,"pts":109.09,"gn":32710,"t":1746935673.816,"r":1,"np":2,"m":"unknown","ac":1.0},
  {"tid":3621343,"sl":"L6","wpm":212.93,"pts":156.15,"gn":32709,"t":1743143710.295,"r":1,"np":3,"m":"unknown","ac":0.99}
]
```

### Field reference (per race)

| Field | Type | Meaning |
|---|---|---|
| `tid` | int | **T**ext **id**. Join against `/pit/text_info?id=<tid>` for the actual quote. |
| `sl` | string | **S**kill **l**evel at the time of the race (snapshot of the user's level). |
| `wpm` | float | Race speed in WPM, rounded to 2 decimals. |
| `pts` | float | Points awarded for the race. |
| `gn` | int | **G**ame **n**umber - sequential per user per universe, starting at 1. Monotonic, never reused. The primary key for a race from this user's perspective. |
| `t` | float | Unix timestamp, seconds with ms precision. |
| `r` | int | Finishing **r**ank (1 = won). |
| `np` | int | **N**umber of **p**layers in the race (including this user). |
| `m` | string | Match **m**ode. Observed: `"unknown"` (default/bot/practice), likely `"ranked"`, `"friends"`. Old races often `"unknown"`. |
| `ac` | float | **Ac**curacy (0.0 - 1.0). |

### Pagination strategy

To pull a user's entire history:

```
let lastGn = null;
while (true) {
  const url = `https://data.typeracer.com/games?playerId=tr:${user}&universe=${u}&n=100`
            + (lastGn !== null ? `&startGameNumber=${lastGn - 1}` : "");
  const page = await (await fetch(url)).json();
  if (page.length === 0) break;
  save(page);
  lastGn = page[page.length - 1].gn;
  await sleep(500); // see 07-gotchas.md
}
```

For a user with 32,710 races that's ~328 requests. See the rate-limit notes.

### Replay / detail

A single race's keystroke replay is **not** in `/games`. It's HTML-only at `/pit/result?id=|tr:<user>|<gn>`. See `04-typing-log.md`.
