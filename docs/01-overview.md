# Overview

## Hostnames in the TypeRacer ecosystem

| Host | Purpose |
|---|---|
| `play.typeracer.com` | The racing client (Flash → HTML5). Not scraped here. Hosts the actual races and WebSocket game server. |
| `data.typeracer.com` | The "Pit Stop" - profile, stats, race history, text database, competition results. **This is what the folder covers.** |
| `blog.typeracer.com` | Blog, out of scope. |

`https://data.typeracer.com/` redirects to `/pit/home`.

## Two kinds of endpoints

### 1. JSON API (public, stable, no auth)

Two endpoints only, both at the root:

- `GET /games?playerId=tr:<username>&universe=<u>&n=<int>`
- `GET /users?id=tr:<username>&universe=<u>`

Response is `application/json` but served with `Content-Type: text/html; charset=utf-8` (known quirk - treat as JSON anyway).

### 2. HTML pages under `/pit/*`

Server-rendered Django-ish templates. No JSON alternative - you scrape the HTML. Classes are stable (`profileTableHeaderPoints`, `Scores__Table__Row`, `fullTextStr`, `userProfileTextLink`, etc.). See `03-html-endpoints.md` for the exact selectors per page.

## User identifiers

| Context | Format | Example |
|---|---|---|
| JSON API `id` / `playerId` | `tr:<username>` | `tr:joshua728` |
| HTML `user=` query | `<username>` | `joshua728` |
| Race id | `|tr:<username>|<gameNumber>` | `|tr:joshua728|32710` |
| Ghost race URL | `ghost=%7Ctr%3A<user>%7C<gn>` | `ghost=%7Ctr%3Ajoshua728%7C32710` |

The pipe `|` must be URL-encoded as `%7C` when passed in a query string. Both `|` and `%7C` are accepted by the server for `/pit/result?id=...`.

Bots (vs human users) use the prefix `bot:` instead of `tr:`. Example: `ghost=%7Cbot%3A40%7C<textId>` runs against bot level 40 on a given text.

## Universes

A **universe** is a separate scoreboard / text pool. Every endpoint except the texts page accepts `universe=`. The default is `play` (classic English multiplayer). Discovered values (from the race_history dropdown):

```
play, accuracy, anime, championship, christmas, dictionary,
easytexts, eugene, jon, lang_fr, lang_ms, lang_nl, marathon, scraex
```

Plus per-language universes beyond `lang_fr/ms/nl` exist (the profile's per-universe table also lists them). Stats are per-universe: a player's wpm/points in `play` are independent from `lang_fr`.

Passing an unknown universe returns 404.

## Auth

No login is required for any of the data in this folder. There's a cookie consent dialog (`#didomi`, visible in the `snapshot`) but it's purely client-side - server responses are identical with or without consent.

Logged-in features (not scraped here):
- `/pit/profile` without `user=` shows your own profile → redirects to login if guest.
- `/pit/my_texts` → your personal texts.
- `/pit/race_history` without `user=` → your own history.

For public scraping, always pass `user=` / `playerId=`.

## Universe-less default

If `universe` is omitted, the server assumes `play`.

## Encoding

Responses are UTF-8. Usernames can contain `_`, digits, letters. Text content in races is UTF-8 including accented characters (useful for `lang_fr`).
