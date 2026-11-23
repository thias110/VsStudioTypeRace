# HTML endpoints - `/pit/*`

Everything that isn't `/users` or `/games` is server-rendered HTML. The classes are stable and the markup is friendly to a small set of CSS/regex selectors. Pages checked live and parsed below.

For each endpoint: URL, query params, what to extract, selectors.

---

## `GET /pit/profile?user=<name>&universe=<u>`

Full profile page. Mostly a nicer render of `/users`, plus badges, per-universe stats table, "About" section, avatar.

### Interesting data vs `/users`

- **Join date** (`Racing Since:`) - not in the JSON.
- **Location** (country name, not just code).
- **Keyboard layout** (Qwerty, Dvorak, etc.).
- **Badges**: `img[data-badge]` with tooltip HTML inside a `<script>` right after. Badge names: `daily-competition-winner`, `weekly-competition-winner`, `monthly-competition-winner`, `yearly-competition-winner` (ranks encoded in the filename, e.g. `d2.svg` = daily rank 2).
- **About text** (free-form user bio, often contains YouTube / Twitch links).
- **Per-universe stats table** (races, avg wpm, best wpm, points) across every universe the user ever raced in.

### Selectors

| Field | Selector |
|---|---|
| Full avg WPM | `.Profile__Stat__Wrapper:nth-child(1) .Stat__Top` (first `Full Avg.`) |
| Best Race | `.Stat__Top` next to `<span class="Stat__Btm">Best Race</span>` |
| Total races | `.Stat__Top` next to `Races` label |
| WPM % (percentile) | `.Stat__Top` next to `WPM %` |
| Skill Level | next to `Skill Level` label |
| Exp Level | next to `Exp Level` label |
| Racing Since | `.About span:contains("Racing Since:") + span` |
| Location | same pattern, label `Location:` |
| Keyboard | same pattern, label `Keyboard:` |
| Avatar URL | `.profileCar` inline `background-image:url(...)` |
| About blurb | `.Section__Card__Body` inside the section whose `<h2>` is `About` |
| Per-universe rows | `.Scores__Table__Row-universe`, each row has universe name link + 4 stat divs |
| Badges | `img[data-badge]`, filename encodes rank |

---

## `GET /pit/race_history?user=<name>&universe=<u>&n=<n>&startDate=<yyyy-mm-dd>`

Paginated race list with replay / ghost links. HTML version of `/games`.

### Query params

| Param | Values | Notes |
|---|---|---|
| `user` | username | no `tr:` prefix |
| `universe` | universe id | |
| `n` | 20, 50, 100 | the form dropdown; larger values probably clamp |
| `startDate` | `YYYY-MM-DD` | date filter (pagination) |

### Rows (one per race)

`.Scores__Table__Row` contains cells in this order:

1. Race number (`gn`), inside `<a href="/pit/result?id=|tr:<user>|<gn>">`
2. Mode (`-` when unknown)
3. Speed (`"242 WPM"`)
4. Accuracy (`"100%"`)
5. Points (`"109"`)
6. Place (`"1/2"`)
7. Date (`"May 11, 2025"`)
8. Options cell: replay icon + ghost icon

### Extracted URLs per row

- Replay/details: `/pit/result?id=|tr:<user>|<gn>`
- Ghost race: `https://play.typeracer.com?ghost=%7Ctr%3A<user>%7C<gn>`

---

## `GET /pit/result?id=|tr:<user>|<gn>`

The single most data-rich page on the site. Contains the full keystroke replay.

Pipe `|` works raw or as `%7C`. Server returns the same page either way.

### Sections

1. **Race Details table**: Racer, Race Number, Date (long format with timezone), Speed, Accuracy, Rank (`"1st place (out of 2)"`).
2. **Text typed** section: the full quote, source (book/movie/song), author, link to `/pit/text_info?id=<tid>`.
3. **Typing Review** section: inline `<script>` sets `var typingLog = "TLv1,..."` - full keystroke replay. See `04-typing-log.md`.
4. A `<div id="typingLogReplayPlayer">` host for the player widget (`TypingLog.nocache.js` from GWT).

### Selectors

| Field | Where |
|---|---|
| Racer | `.raceDetails tr:nth-of-type(1) td:nth-of-type(2) a` |
| Date | `.raceDetails tr:nth-of-type(3) td:nth-of-type(2)` text |
| WPM | `.raceDetails` row labeled `Speed`, strip `WPM` |
| Accuracy | `.raceDetails` row labeled `Accuracy` |
| Rank | `.raceDetails` row labeled `Rank` (regex `(\d+)(?:st|nd|rd|th) place \(out of (\d+)\)`) |
| Text | `.fullTextStr` contents |
| Text source | the div right after `.fullTextStr` (format: `— <Title> (<type>) by <Author> (<a href="/pit/text_info?id=...">see stats</a>)`) |
| Text id | regex `text_info\?id=(\d+)` on that block |
| Typing log | `/var typingLog = "([^"]*)";/` on the HTML |

---

## `GET /pit/text_info?id=<textId>`

Per-text stats and top 10 all-time board for that text in each universe.

### Sections

1. Text (quote + source + language + "Practice this text" link to `play.typeracer.com?ghost=%7Cbot%3A40%7C<textId>`).
2. Aggregate stats: *typed N times, avg speed, avg accuracy*.
3. Top 10 scores: rank, user, speed, accuracy, points, place (how they placed in that race), date.

### Selectors

| Field | Where |
|---|---|
| Quote | `.fullTextStr` |
| Source | sibling `<div>` under `.textTable` |
| Language | `<td>` after `Language:` label |
| Times typed | regex `This text has been typed\s*(\d+)\s*times` |
| Avg speed | `.avgStatsTable tr:nth-of-type(1) td` (strip `WPM`) |
| Avg accuracy | `.avgStatsTable tr:nth-of-type(2) td` (strip `%`) |
| Top 10 rows | `.scoresTable tr` (skip header): rank, user link, speed, accuracy, points (may be `N/A`), place, date |

Points column shows `N/A` for races before the current points system (pre ~2017).

---

## `GET /pit/texts?universe=<u>&q=<search>&type=<type>&language=<lang>&skip=<n>`

Full text database with filters.

### Query params

| Param | Values |
|---|---|
| `universe` | universe id (default `play`) |
| `q` | free-text search over title + body |
| `type` | ``, `book`, `movie`, `poem`, `song`, `software`, `game`, `other` |
| `language` | `` or any of the ~45 language codes listed (`english`, `french`, `spanish`, `arabic`, `chinese`, `chinese_traditional`, …). See `samples/texts.html` for the full dropdown. |
| `skip` | int, offset for pagination (sibling params `offset`, `page` also return a 200 but it's unclear which paginates correctly - test on the output). |

### Rows (`<tbody> <tr>`)

Each row is 4 cells:

1. Title + author + first line of the quote. Title is `<a href="/pit/text_info?id=<id>">`.
2. Type (`Book`, `Song`, …).
3. Language (`English`, `French`, …).
4. Length (character count, integer).

### Selectors

| Field | Where |
|---|---|
| Text id | regex on `text_info\?id=(\d+)` inside the row's `<a>` |
| Title | `<a title="...">` text |
| Author | `<span>` sibling to the `<a>` (format ` by <author>`) |
| Preview | second `<div>` inside first `<td>` |
| Type | 2nd `<td>` |
| Language | 3rd `<td>` |
| Length | 4th `<td>`, integer |

---

## `GET /pit/competitions`

Index page listing recurring competitions. Currently two:

- `Classic` → `/pit/competitions/classic`
- `Quote of the Day` → `/pit/competitions/qotd`

Historic / one-shot events may appear here too when active.

---

## `GET /pit/competitions/classic?universe=<u>&kind=<k>&date=<d>`

### Query params

| Param | Values |
|---|---|
| `universe` | universe id |
| `kind` | `day`, `week`, `month`, `year` |
| `date` | `YYYY-MM-DD` for day/week; `YYYY-MM` for month; `YYYY` for year (not strictly tested for month - check samples) |

### Content

- Competition period info (end time, countdown).
- `scoresTable` with ranked users. Columns observed:

  1. Rank (1, 2, 3, …).
  2. User link + country flag (`.flag.flag-<cc>`).
  3. Total points in period (e.g. `30,947`).
  4. Average WPM for the period.
  5. Best WPM in the period.
  6. Accuracy average.
  7. Races count.

### Selectors

| Field | Where |
|---|---|
| Rows | `table.scoresTable tr` (skip header) |
| User | row's `.userProfileTextLink` text + `href` |
| Country | row's `.flag.flag-<cc>` → `cc` |
| Points/WPM/Acc/Races | `<td>` cells in the order above; strip units |

---

## `GET /pit/competitions/qotd?universe=<u>&date=<d>`

Daily Quote-of-the-Day competition. Exposes the day's text (see `.fullTextStr` + source block), then a leaderboard structured like `/classic`.

Entry URL for the race itself: `https://play.typeracer.com?qotd=true`.

---

## Other pages (confirmed exist but not fully mapped)

- `/pit/home` - landing. Mostly marketing / recent competition highlights for guests.
- `/pit/upgrade_account` - paywall.
- `/pit/signup`, `/pit/login` - auth forms. `continueURL=` on `/pit/login` is honored.
- `/pit/my_texts` - user-created texts (auth required).

## Confirmed 404 (don't bother)

- `/pit/text` (singular) → 404
- `/pit/text_stats` → 404
- `/pit/leaderboard`, `/pit/leaderboards` → 404
- `/pit/stats`, `/pit/race_stats`, `/pit/activity` → 404
- `/pit/compare` → 404
- `/game`, `/stats`, `/leaderboard` at root → 404 / 400

So any "leaderboard" needs to be built from `/pit/competitions/classic` or by aggregating `/pit/text_info` top 10s.
