# TLv1 - TypeRacer Typing Log format

Source: inline `<script>var typingLog = "...";</script>` on `/pit/result?id=|tr:<user>|<gn>`.

This is the full keystroke replay: every character the user typed, how long it took, every backspace, every correction. It's what powers the little replay widget on the race result page. It is also the single most useful data point on the site for building anything beyond simple stats.

## High-level shape

The string has **three sections separated by `|`**:

```
TLv1,<lang>,<total_ms>,<SEGMENT_SEGMENT_...SEGMENT>|<DETAIL_LOG>
```

Real captured example (race 32710, joshua728, 242 WPM):

```
TLv1,en,163,M18o33n65e33y34,33 50m36o47n50e35y32,50 67H83o50n33e34y16 86B65u84n0n65y68!99 ...|0,7,18,0+M,33,1+o,65,2+n,33,3+e,34,4+y,33,5+,,50,6+ ,7,7,36,0+m,47,1+o,50,2+n,35,3+e,32,4+y,50,5+,,67,6+ ,14,6,83,0+H,50,1+o,33,2+n,34,3+e,16,4+y,86,5+ , ...
```

(See `samples/result.html` for the full string.)

## Section A - Header

Comma-separated prefix:

| Index | Value | Meaning |
|---|---|---|
| 0 | `TLv1` | Format version. |
| 1 | `en` | Language code. |
| 2 | `163` | Total race time in **centiseconds** (so 163 cs ≈ 1.63 s). Actually: this is the total race time scaled - double check against the race's WPM when parsing. In the example 163 doesn't match 1.63s (the race was clearly longer), so it may be a count of *typed characters* or a scale factor. Measure against known races before trusting. |

(The server computes WPM from this log itself; it's reproducible.)

## Section B - Per-word timing summary

After the header, before the `|`, there is a **list of words** separated by single spaces. Each word is a sequence of `<char><ms>` tokens:

```
M18o33n65e33y34,33 50m36o47n50e35y32,50
 |-----word 1-----|  |----word 2----|
```

Each character is followed by its **inter-keystroke delay in milliseconds** since the previous character. The leading number before the first char of word 2 (`50`) is the delay from the end of word 1 to the start of word 2 (the space delay, roughly).

This section gives **per-character typing speed** without having to parse the detail log. Good enough for heatmaps, slowest-character analysis, and bi-gram timing.

## Section C - Detail log (after `|`)

A richer event log. Still comma / space separated but denser. The leading tokens of each group encode the chord/event structure, e.g.:

```
0,7,18,0+M,33,1+o,65,2+n,33,3+e,34,4+y,33,5+,,50,6+ ,
^ ^ ^   ^^^^   ^^^^^  ^^^^^  ...
| | |   |      |
| | |   |      \-- (index, delay_ms, + <char>) - insertion at position 1 with 33 ms delay
| | |   \-- same for position 0
| | \-- initial delay before first key
| \-- number of chars in this "chunk"
\-- cursor starting position (maybe)
```

Observed event tokens:

- `N+<char>` - insert `<char>` at position `N` (the common case).
- `N-<char>` - delete `<char>` at position `N` (backspace). Not present in a perfect race; appears when the user makes a mistake.
- `<N>, ` - separator between chunks (user paused, chunk begin).

### Parser strategy

For a quick scraper:

1. `log.split("|")` gives `[header_and_summary, detail]`.
2. On the summary half, split on spaces to get per-word strings; within a word, match `/([^\d])(\d+)/g` to yield `[char, delay_ms]` pairs.
3. On the detail half, split on `,` and walk tokens. Each token is either:
   - pure digits → a count / position,
   - `<digits>+<char>` → insertion,
   - `<digits>-<char>` → deletion,
   - `<char>` alone → raw char after a position/delay pair.

This is enough to reconstruct: full timeline of events, per-character WPM, where the user slowed down, how many mistakes and where, what was deleted.

### Things you can compute from a single log

- Instantaneous WPM over time (5-char window).
- Slowest and fastest characters.
- Bi-gram and tri-gram timings (which key transitions are slow).
- Error rate per character position.
- "Where did I lose the race" moments - longest single pause.
- Session heatmap of hand strain (combine with keyboard layout in profile).

### Reconstructing WPM

Standard TypeRacer WPM = (chars / 5) / (minutes). Chars = length of the quote. Minutes = total time derived from the log. Spot-check your parser against the `Speed` field shown on the race result page - they should agree to within 0.5 WPM.

### The player

The GWT compiled JS at `/public/TypingLog/TypingLog/TypingLog.nocache.js` is the reference implementation. It's obfuscated but reverse engineerable if you want the exact semantics. Not worth it for most uses - the summary section is enough.

## Not in the log

- Keyboard layout (get it from profile).
- Opponent timings (not exposed - only the viewed racer's log).
- Screen position / UI events.
- System clock - timings are relative, race start = 0.
