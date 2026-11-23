# Universes

A universe is a separate scoreboard and (usually) a separate text pool. Every stat endpoint takes `universe=<id>`, with `play` as the implicit default.

## Discovered universes

From the race_history form dropdown (confirmed valid):

| Id | Notes |
|---|---|
| `play` | Default multiplayer English. |
| `accuracy` | Scoring rewards accuracy heavily. |
| `anime` | Anime-themed quotes. |
| `championship` | Tournament universe. |
| `christmas` | Seasonal. |
| `dictionary` | Random word lists instead of quotes. |
| `easytexts` | Easier/shorter quotes. |
| `eugene` | Named/custom universe. |
| `jon` | Named/custom universe. |
| `lang_fr` | French. |
| `lang_ms` | Malay. |
| `lang_nl` | Dutch. |
| `marathon` | Long quotes. |
| `scraex` | Named/custom universe. |

From the profile per-universe table you'll also see any universe the user has raced in, even if it isn't in the public dropdown. That's how `lang_fr/ms/nl` were confirmed - every other `lang_<cc>` likely exists too (lang_es, lang_de, lang_it, lang_pt, lang_ru, lang_pl, lang_ar, lang_zh, lang_ja, lang_ko, etc.). Test by hitting `/users?id=tr:someone&universe=lang_de` - a 200 with non-null `tstats.cg` for anyone who's raced in it is proof.

## Behavior per endpoint

| Endpoint | Universe effect |
|---|---|
| `/users` | Returns stats scoped to that universe. User always exists (`"disqualified":false` + zeros if never played there). |
| `/games` | Only returns races from that universe. **`gn` is per-universe** - a user can have `gn=1..32710` in `play` and `gn=1..36` in `dictionary`. |
| `/pit/profile` | Main stats shown are `play`. Per-universe table at bottom lists all. |
| `/pit/race_history` | Scoped. |
| `/pit/result` | The race id `|tr:user|gn` already encodes universe via the gn (which is unique within a universe). But `/pit/result` historically always resolved against `play` - verify with a lang_fr race if you need cross-universe replay. |
| `/pit/text_info` | **Not universe-scoped** - text ids are global, same quote is used across universes with different language pools. But the Top 10 list shown on text_info may differ per universe (needs confirmation). |
| `/pit/texts` | Scoped. |
| `/pit/competitions/*` | Scoped. Only `play` was visible in the universe dropdown of the competition page - other universes may or may not run competitions. |

## Resolving universe for a race

If you only know a `gn` and a user, you need to know the universe because `gn` is per-universe. In practice:

- Races from `/games?universe=play` have unambiguous universe.
- The race id `|tr:<user>|<gn>` passed to `/pit/result` resolves against the user's history across universes - the server picks the right race. You can confirm the universe from the "Text" block (text id → `/pit/text_info` shows the language).
