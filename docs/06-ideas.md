# What you can build - feature → endpoints map

Grouped by the kind of thing you want. Each entry lists the endpoints that feed it and what work is left to glue together.

## 1. User lookup and profile snapshot

- `/users?id=tr:<u>&universe=<u>` for the lifetime numbers.
- `/pit/profile?user=<u>&universe=<u>` for join date, keyboard, badges, country name, about blurb, per-universe table.

Combine: one JSON read + one HTML scrape, cache both for N minutes.

## 2. Full race history dump

- `/games?playerId=tr:<u>&universe=<u>&n=100` in a loop paginated by `startGameNumber`.
- For each race, join `tid → text_info` on first encounter and cache per-text data.

Yields a per-race CSV: `gn, t, tid, wpm, acc, pts, rank, players, mode, level`.

## 3. Race replay (keystroke-level)

- `/pit/result?id=|tr:<u>|<gn>` → extract `typingLog` string → parse per `04-typing-log.md`.

Enables: per-character WPM, slow-key heatmap, mistake map, pause detection, bi-gram timings. Store the raw `typingLog` string - cheap to re-parse later.

## 4. Text / quote database

- `/pit/texts?universe=<u>&q=<search>&type=<t>&language=<lang>&skip=<n>` paginated.
- `/pit/text_info?id=<tid>` per text.

Yields: text id, title, author, type, language, length, times typed, avg wpm, avg accuracy, top 10 scores.

Useful for:

- Picking a text to race by length / difficulty.
- Finding your personal gap vs the #1 on each text.
- Scoring text "difficulty" from the aggregate avg WPM.

## 5. Head-to-head comparison

No direct endpoint - build it yourself:

- Pull `/games` for both users.
- Group by `tid`, match up rows where both raced the same text.
- Compute the delta per matched text.

With enough overlap, this gives a direct per-text matchup instead of relying on average WPM comparisons.

## 6. Daily / weekly / monthly leaderboards

- `/pit/competitions/classic?universe=<u>&kind=<day|week|month|year>&date=<d>`.

Scrape the `scoresTable`. Store once per period. This is the only official leaderboard surface - there is no global all-time leaderboard via API.

For an all-time top list, you can build one by aggregating `/pit/text_info` top 10s, or by crawling known top players (seed from the competitions pages).

## 7. Personal analytics dashboard

- Pull `/games` for the user.
- Bucket by day / week / month → activity chart.
- Rolling WPM average over last N races → progress chart.
- Join `tid → text_info.language` → per-language breakdown.
- Join `tid → text_info.length` → WPM-vs-text-length scatter.
- Join `tid → text_info.avg_wpm` → "difficulty adjusted" WPM.

## 8. Text recommender

Score texts by `user_recent_avg_wpm - text_avg_wpm`:

- Bigger positive gap = easy for this user.
- Big negative gap = text is punishing for this user.

Suggest texts where the gap is within ±X WPM of current ability for targeted practice. Needs `/pit/text_info` on many texts.

## 9. Keystroke pattern mining (requires many `/pit/result` calls)

Pull the typing log for the last N races of a user, aggregate bi-gram timings across races, find the user's slowest key transitions. Cheapest way to improve WPM practically.

Cost: 1 HTTP call per race, don't do this for 32k races - sample 200 of the most recent.

## 10. Ghost race URL generation

To replay any historic race against a specific player's log (in the real client):

```
https://play.typeracer.com?ghost=%7Ctr%3A<user>%7C<gn>
```

Or against a bot on a specific text:

```
https://play.typeracer.com?ghost=%7Cbot%3A<bot_level>%7C<text_id>
```

Bot levels observed: 40 used in `text_info` "Practice this text" button. Range is unclear, likely 1..100.

## 11. Text difficulty estimator

For each text, compute:

- `avg_wpm` (from text_info)
- `avg_acc` (from text_info)
- `length` (from texts database)
- `top10_std` (spread of top 10)

Combine into a difficulty score. Correlate with character distribution (punctuation density, rare letters, etc.) using the quote text.

## What NOT to try (will fail)

- A single "leaderboard" call - doesn't exist, see 03-html-endpoints.md's 404 list.
- Pulling > 100 races in one `/games` call - server caps at 100.
- Looking up a user by numeric id - all public ids are `tr:<username>`.
- Using the JSON API for anything other than `/users` and `/games`.
- Live race data (in-progress races) - that's on `play.typeracer.com` via a separate WebSocket and out of scope here.
