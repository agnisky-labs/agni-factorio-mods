# Releasing

A release is of one mod. The shared `/agni:release` skill follows the same outline in every project; this guide is what
agni-factorio-mods adds to it, and where it differs.

## Cutting a version

- **What is in it:** `git log <mod>/v<last>..HEAD -- mods/<mod>` (or since the last release commit when there is no tag yet),
  and the top section of `mods/<mod>/changelog.txt`. Each mod keeps Factorio's own changelog format, not `CHANGELOG.md`.
- **The version:** a patch for fixes; a minor for new items, new settings or a new Factorio version; a major for a change that
  breaks saves or removes a setting. The maintainer decides.
- **The branch** is `release/<mod>-<version>`.
- **A new Factorio version:** if `factorio_version` changes, the report from `npm run api-diff` must exist in
  `docs/factorio-updates/`, and every item in the mod's section is dealt with or explained. `FACTORIO_VERSION` in
  `.github/workflows/tests.yml` changes with it.
- **Setting it:** `npm run version -- <mod> <patch|minor|major|x.y.z>`. It sets the version in `info.json` and opens a dated
  section in `changelog.txt`.
- **The changelog:** one entry per change a player can notice, following `.claude/rules/writing.md`. The maintainer approves
  the exact text before it is committed.
- **The review:** `/code-review` on the diff since the last release, and what it finds is fixed.
- **The gate:** `npm run verify`, `npm run smoke` and `npm run smoke -- --space-age`. A failure is fixed, never skipped.
- **In the game,** by the maintainer, with `npm run link -- <mod>` and any `<mod>_*.zip` moved out of the mods folder: the
  settings show their names and descriptions, and the changed behaviour works (for Bulk Materials: an assembler on gears shows
  the multiplied output and the right time, with and without Space Age).
- **The commit** is `Release <mod> <version>`. No tag: the workflow makes it.
- **`stats.json`:** not written yet. How a repository of several mods, each with its own version, fills it is settled at its
  first release under this guide.

## The maintainer's part

1. Merge the pull request into `main`.
2. **Actions, Release, Run workflow** on `main`, with the mod picked. Tick **dry run** first if anything in the workflow changed:
   it builds and checks everything and publishes nothing.
3. The run checks the version, the changelog section and that the version is not released yet, runs the tests, then tags
   `<mod>/v<version>` and publishes the GitHub Release with `<mod>_<version>.zip` and the changelog section as notes.
4. Upload that zip to https://mods.factorio.com/ by hand.

## What to check once it is live

- `git ls-remote --tags origin` has `<mod>/v<version>`.
- The release page lists `<mod>_<version>.zip`, with the changelog section as its notes.
