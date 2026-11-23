# Captured samples

Raw HTTP responses captured 2026-11-22 against `https://data.typeracer.com/`. Use these for:

- Testing your parser offline.
- Diff-comparing against a fresh pull to detect site changes.
- Reference when the docs say "the response looks like this".

## Files

| File | Endpoint | Universe |
|---|---|---|
| `users.json` | `/users?id=tr:joshua728&universe=play` | play |
| `games.json` | `/games?playerId=tr:joshua728&universe=play&n=5` | play |
| `profile.html` | `/pit/profile?user=joshua728` | play |
| `race_history.html` | `/pit/race_history?user=joshua728&n=5` | play |
| `result.html` | `/pit/result?id=\|tr:joshua728\|32710` | play |
| `text_info.html` | `/pit/text_info?id=3621210` | - (global) |
| `texts.html` | `/pit/texts?universe=play` | play |
| `competitions.html` | `/pit/competitions?universe=play` | play |
| `competitions_classic.html` | `/pit/competitions/classic?kind=day&date=2026-11-21` | play |
| `competitions_qotd.html` | `/pit/competitions/qotd` | play |

The `joshua728` user is public and a top racer - safe to re-run these URLs anytime.

## Refresh

```powershell
# from repo root
cd docs/samples
# ...run the same Invoke-WebRequest batch that originally fetched them
```

See `docs/00-README.md` for the smoke-test URLs.
