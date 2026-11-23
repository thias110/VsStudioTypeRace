# Gotchas and operational notes

Stuff that will bite if you don't know about it.

## HTTP

- **Server is a GAE / App Engine style stack.** Behaves like Django under the hood.
- **Content-Type is wrong for JSON.** `/games` and `/users` return JSON but with `Content-Type: text/html; charset=utf-8`. `JSON.parse` the body anyway. Do not trust the header to route your parser.
- **404 pages** are a plain `Not Found` string, 9 bytes. If a response body is literally `"Not Found"` with status 404, the endpoint doesn't exist.
- **400 Bad Request** returns `"Bad Request"` (11 bytes). Means the endpoint exists but you're missing / mis-shaping a required param.
- **200 with `Not Found`** does not happen - don't bother distinguishing.

## Rate limiting

- No explicit `X-RateLimit-*` headers observed.
- In practice, the site serves bursts fine but will slow / 429 if you hammer it. Reasonable rule: **≤ 2 requests/second sustained**, with jitter. A full history dump of a user with 32,710 races (328 pages of 100) at 2 req/s is ~3 minutes - acceptable.
- Add `User-Agent: <your-app>/<version> (+contact)` so admins can reach you if you cause issues.

## Pagination caps

- `/games?n=X` caps at ~100 regardless of `n`. Verified: `n=200`, `n=500`, `n=1000` all return 100 rows.
- Paginate backward with `startGameNumber=<last_gn_in_prev_page - 1>` for cleanest results.
- `startDate` is Unix seconds (not ms, not ISO).

## HTML parsing

- Pages are stable (classnames like `Scores__Table__Row`, `profileTableHeaderPoints`, `scoresTable`, `.fullTextStr`, `.userProfileTextLink` look BEM-ish and have been around for years). Use a real HTML parser (cheerio, lxml, etc.) rather than regex except for the `typingLog` string which is cleanest with regex.
- Dates are rendered in **user's locale on the client**, but the server-rendered strings in the source are in `en-US` short format (`May 11, 2025`) or long format (`Sun, 11 May 2025 3:54:33`). The long format omits timezone - assume UTC.
- Prefer scraping the hidden `data-date="..."` attributes where present (ISO-8601) over the human text.

## Consent dialog

The Didomi consent dialog appears in the DOM on first visit. It has zero effect on server responses - you can ignore it entirely when scraping. If you're driving a real browser, you may need to accept or dismiss it before interacting with form elements that are behind the overlay.

## Universes gotcha

- Game numbers (`gn`) are per-universe. A user's `gn=100` in `play` is a completely different race from `gn=100` in `lang_fr`.
- Points and WPM lifetime stats are per-universe too.
- There is **no** combined "all universes" view - you must sum manually if you want totals.

## Private profiles

- `/users` returns `"private": true` and keeps `tstats` filled.
- `/games` for a private profile returns `[]`.
- `/pit/profile?user=<private>` renders the page but hides the race list.

## Disqualified users

- `"disqualified": true` means TypeRacer's anti-cheat flagged them. Their public stats are still returned but they're usually hidden from leaderboards.

## Race ids

- The `|` pipe character in the race id needs URL encoding as `%7C` in a query string. Most libraries handle it; verify if you hand-build URLs.
- Both `?id=|tr:user|123` and `?id=%7Ctr%3Auser%7C123` are accepted.

## Text ids

- Integers, globally unique across universes.
- Range: at least `3000000` → `5400000+` observed. Don't assume contiguous.
- Finding "all text ids" is a crawl problem - iterate `/pit/texts` across all languages / types / skip pages.

## Avatars

- Served from `/public/images/avatars/<avatar_filename>` where `<avatar_filename>` is the `avatar` field of `/users`.
- Format `<prefix>-<name>.svg`. Prefixes: `premium-`, `ultimate-`, `core-`, plain.

## Encoding

- UTF-8 everywhere. Non-ASCII in quotes (e.g. the `Beyoncé` author name in `/pit/texts` sample) is passed through raw.

## Time

- Server stores times in UTC. `/games` `t` field is seconds-since-epoch (float).
- Competition `endsAt` uses ISO-8601 UTC in `data-date=` attributes.
- The `pit/result` "Date" row is in UTC without saying so. Trust the `t` field from `/games` instead when exact timing matters.

## Robustness

- Always check `/users` first to confirm the user exists before pulling `/games`. A nonexistent user returns 404 at `/users` but the shape at `/games` degrades silently (empty array).
- Cache aggressively. Text info and text search results don't change per-user and rarely change at all. Stat endpoints update as the user races - 60s TTL is usually fine.
