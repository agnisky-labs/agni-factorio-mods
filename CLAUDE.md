# agni-factorio-mods

Agni Sky's Factorio mods, one folder each under `mods/`, with shared Node scripts that test, version and package them. Today:
`mods/bulk-materials` and `mods/emergency-drone-kit`, both on the mod portal.

The Factorio community is flooded with low-quality AI-made mods. These must not look or behave like one: every change is small,
tested, checked in the real game, and every word a player reads is approved by the maintainer.

**Stage:** released. **The repository is public:** every file, commit, pull request and issue is visible to anyone. A mod is
published by the Release workflow, started by hand by the maintainer, never by a merge. One branch and one pull request
per change.

The shared Agni Sky rules load from the workspace folder above this repository. If the section "Agni Sky: shared agreements" is
not in your context, say so and stop: do not work without them, and do not reconstruct them.

## Never

- **Never change existing players' games.** A new setting or behaviour is off by default (or 1x), so players opt in. When a change
  would alter what an existing save gets at its current settings, say so and ask first.
- **Never guess about Factorio modding.** Look it up on https://lua-api.factorio.com at the version the mod targets, and cite the
  page; vanilla names and values come from the game's data, not memory (`.claude/rules/lua.md`).
- **Never commit player-facing text the maintainer hasn't seen word for word** (READMEs, changelog, locale, the `info.json`
  description): `.claude/rules/writing.md`.
- `archive/<name>/` holds zips from before GitHub Releases: never changed or read.

## Commands

- `npm run verify`: every check that runs on this PC. `npm test` (the tests, in Node; Lua runs in fengari), `npm run check`
  (links between documents, the approved technologies, committed secrets, and the shared checks of `@agni/dev-tools`: script
  names, workflows, writing, comments and the README outline), `npm run package` (every mod's zip, in `dist/`) and
  `npm run audit`. Not in it: luacheck (CI only) and the smoke tests in the game (below).
- `npm run version -- <mod> <patch|minor|major|x.y.z>`: the only way to change a version.
- `npm run package [-- <mod>]`, `npm run link -- <mod> [--unlink]`.
- `npm run thumbnail -- <mod>`: builds `mods/<mod>/thumbnail.png` from `art/<mod>/` in the house style.
- `npm run smoke [-- --space-age]` with `FACTORIO_BIN` set (locally:
  `D:/SteamLibrary/steamapps/common/Factorio/bin/x64/factorio.exe`): loads the mods in the real game and runs each mod's
  `tests/smoke-check.mjs`. It exits by itself.
- `npm run api-diff -- <from> <to> [<mod>]` with `FACTORIO_DATA` or `FACTORIO_BIN`.
- luacheck (`.luacheckrc`) runs only in CI.
- `npm run check:docs` (links between documents) and `npm run check:packages` (everything used is on `.claude/approved.json`), from
  `@agni/dev-tools`, with their settings in `agni.config.json`; `npm run versions` before adding or upgrading anything.

## Layout

| Path | What |
| --- | --- |
| `mods/<name>/` | A mod as it goes in the zip, plus `tests/` and `README.md` (not packaged). |
| `tests/` | Checks every mod gets: info.json, changelog format, settings against locale, the zip, the writing check. |
| `scripts/` | The npm scripts. `scripts/lib/lua.mjs` runs a mod's Lua in Node against mock `data.raw`, and its `control.lua` against a mock runtime. |
| `docs/factorio-updates/` | `api-diff` reports, one per Factorio version change. |
| `art/<name>/` | A mod's thumbnail sources: the maintainer's `icon.svg`, `thumbnail.json`, earlier rounds. Not packaged. |
| `art/brand/` | The Agni Sky mark from https://brand.agnisky.com, used in every thumbnail. Never edited. |

## Invariants

- **A behaviour change gets a test** in `mods/<mod>/tests/`. `npm run verify` passes before anything is called done; when Factorio
  is installed, so does `npm run smoke` (both variants).
- **The version lives only in `info.json`.** `npm run version` sets it and opens a dated section in `changelog.txt`; tests fail
  while a category is empty or the top section isn't the `info.json` version.
- **Releases** come from the Release workflow (it creates the tag `<mod>/v<version>`). The zip is always
  `<mod>_<version>.zip` from `info.json`. A new mod goes in the workflow's `mod` dropdown too (`tests/workflows.test.mjs`).
- **A new Factorio version:** run `npm run api-diff -- <old> <new> <mod>`, read the mod's section of the report, then change
  `factorio_version` in `info.json` together with `FACTORIO_VERSION` in `.github/workflows/tests.yml` (their major.minor must
  match), and run `npm run verify` and both smoke variants against the new game.

## Skills and reviewers

- `/agni:release`: a release of one mod, following [docs/guides/releasing.md](docs/guides/releasing.md).
- `/new-mod`: a new mod under `mods/`.
- `/bulk-materials-add-item`: another item in Bulk Materials.
- `/thumbnail`: a mod's thumbnail, from the maintainer's SVG, in the house style.

## Docs

`docs/README.md` is the index; `docs/roadmap.md` holds future work. Known issues are filed under the mod's name, or `General`.

## Exceptions

- **A one-line `if ... then return end` is allowed in Lua for an early return** (2026-12-01), where the shared rule puts braces, or
  here a block, on every `if`. Anything that does work gets its own lines (`.claude/rules/lua.md`).
