# AGENTS.md

## Project

VsStudioTypeRace: a local, single-user typing trainer for developers, inspired by TypeRacer. Users type code snippets and command lines, practise VS Code / Visual Studio keyboard shortcuts, and play a programming quiz (merged from the user's CodeDuel app, see `fusion/`). UI and data are in French. No accounts, no deployment: the solo app is 100 % local (localStorage). The only server is the optional LAN multiplayer server (`npm run multi`, `server/`), for races and quiz games between friends on the same private network; it is never exposed to the Internet and stores nothing.

## Where things are

- `docs/00-plan.md` - the validated plan and decisions (languages, Swiss French QWERTZ keyboard, chords, modules). Read it first.
- `README.md` - how to run, scripts, folder layout.
- `data/README.md` - data format. `src/data/schema.ts` is the executable version; `npm run validate-data` must pass.
- `data/layout-to-verify.md` - symbol shortcuts whose Swiss French key is not confirmed (recognition mode only until filled).
- `docs/01-…07-*.md` - earlier reverse engineering of data.typeracer.com (inspiration only, the app never calls it).
- `docs/09-multijoueur.md` - how to try the LAN races and quiz rooms on two real PCs (firewall, checklist).
- `generation/` - the weekly update from the user's courses on Google Drive (`sources.json`: folders read and excluded; `README.md`: the procedure the Friday scheduled task follows).
- `fusion/01-analyse.md`, `02-plan.md`, `03-recap.md` - the CodeDuel merge (quiz, Bootstrap): analysis, plan, what was done and what to test by hand.

## Rules

- Never invent a shortcut or a command flag: every entry needs an official `source` URL where it is written as is. Quiz questions (`data/quiz/`) are the one exception: `source` is optional there and a question without one is shown « non sourcée ». Do not invent quiz questions either, except through the weekly course update (`generation/README.md`): generated snippets carry the `genere` tag, generated questions a `-gen-` id, and they only reach `main` through the Friday PR, which is merged automatically once `npm run check` passes (the user's choice) and stays reviewable afterwards.
- `browserCapturable` must match `BROWSER_RESERVED` in `src/data/schema.ts` (the validator enforces it).
- All data and persistence access goes through `src/storage/repository.ts`. Screens never import `src/data/catalog.ts` or touch localStorage.
- `src/engine/` stays pure (no DOM, no storage) so it can be unit-tested.
- Multiplayer: the protocol, its strict validation and the game rules (`src/net/protocol.ts`, `room.ts`, `race-items.ts`, `live.ts`, `race-view.ts`, `quiz-game.ts`) are pure as well (no DOM, no network) and shared with the server. `src/net/client.ts` is the only browser WebSocket code; `server/` is the Node transport (it reads `data/` without modifying it). Any protocol change bumps `PROTOCOL_VERSION` and keeps `parseClientMessage` strict (exact keys, bounded values). Names are always rendered with `textContent`. In a quiz game the server keeps the right answers: never send one before the reveal.
- Style: Bootstrap 5.3, CSS only, installed with npm and imported by Vite (never a CDN); its `--bs-*` variables are bridged to the app colours in `src/ui/styles.css`. Tables go through `dataTable` / `dataTableWith` (`src/ui/dom.ts`) so they get `<thead>` / `<tbody>`.
- Do not add features outside `docs/00-plan.md` without asking the user.

## Commands

`npm run dev`, `npm run check` (validate-data + typecheck + lint + tests, including the integration tests of the multiplayer server on an ephemeral port), `npm run build`, `npm run multi` (build + LAN server on port 4173), `npm run multi:serve -- --port 4180 --host 127.0.0.1`.

## Platform notes

- Windows 11, PowerShell, Node 24 (runs `scripts/*.ts` natively).
- Git repo, pushed to a private GitHub repository (account thias110). Never commit `.env` or `.claude/settings.local.json`.
- Snippets tagged `ecole` reproduce the user's school style (CFPT, see `docs/00-plan.md` Phase 5): keep that style when editing them (Slim 4 + PhpRenderer, hand-written Active Record, no Twig/PHP-DI).
