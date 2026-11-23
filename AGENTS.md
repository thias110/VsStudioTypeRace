# AGENTS.md

## Project

VsStudioTypeRace: a local, single-user typing trainer for developers, inspired by TypeRacer. Users type code snippets and command lines, and practise VS Code / Visual Studio keyboard shortcuts. UI and data are in French. No backend, no accounts, no deployment.

## Where things are

- `docs/00-plan.md` - the validated plan and decisions (languages, Swiss French QWERTZ keyboard, chords, modules). Read it first.
- `README.md` - how to run, scripts, folder layout.
- `data/README.md` - data format. `src/data/schema.ts` is the executable version; `npm run validate-data` must pass.
- `data/layout-to-verify.md` - symbol shortcuts whose Swiss French key is not confirmed (recognition mode only until filled).
- `docs/01-…07-*.md` - earlier reverse engineering of data.typeracer.com (inspiration only, the app never calls it).

## Rules

- Never invent a shortcut or a command flag: every entry needs an official `source` URL where it is written as is.
- `browserCapturable` must match `BROWSER_RESERVED` in `src/data/schema.ts` (the validator enforces it).
- All data and persistence access goes through `src/storage/repository.ts`. Screens never import `src/data/catalog.ts` or touch localStorage.
- `src/engine/` stays pure (no DOM, no storage) so it can be unit-tested.
- Do not add features outside `docs/00-plan.md` without asking the user.

## Commands

`npm run dev`, `npm run check` (validate-data + typecheck + lint + tests), `npm run build`.

## Platform notes

- Windows 11, PowerShell, Node 24 (runs `scripts/*.ts` natively).
- Git repo, pushed to a private GitHub repository (account thias110). Never commit `.env` or `.claude/settings.local.json`.
- Snippets tagged `ecole` reproduce the user's school style (CFPT, see `docs/00-plan.md` Phase 5): keep that style when editing them (Slim 4 + PhpRenderer, hand-written Active Record, no Twig/PHP-DI).
