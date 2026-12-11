---
name: release
description: Prepare a release of one mod: choose the version, set it (info.json and the changelog section), review, check in the real game, commit on a release branch and push it for a pull request. The maintainer merges; the Release workflow publishes the GitHub Release. Use when the maintainer asks to release, cut a version, or ship a mod.
---

# Release

Work on a branch, `release/<mod>-<version>`, started from a freshly pulled `main`. The shared rules for commits and pushing hold.

1. **What's in it:** `git log <mod>/v<last>..HEAD -- mods/<mod>` (or since the last release commit when there's no tag yet), and
   the top section of `mods/<mod>/changelog.txt`. Propose the version and why: patch for fixes, minor for new items or settings
   or a new Factorio version, major for changes that break saves or remove settings. The maintainer decides.
2. **A new Factorio version?** If `factorio_version` changes, the report from `npm run api-diff` must exist in
   `docs/factorio-updates/` and every item in the mod's section must be dealt with or explained. `FACTORIO_VERSION` in
   `.github/workflows/tests.yml` changes with it.
3. **Set it:** `npm run version -- <mod> <patch|minor|major|x.y.z>`.
4. **The changelog:** draft one entry per change a player can notice, following `.claude/rules/writing.md`. Show the maintainer
   the exact text; change it until they approve it.
5. **Review:** run `/code-review` on the diff since the last release and fix what it finds.
6. **Checks:** `npm run verify`, `npm run smoke`, `npm run smoke -- --space-age`. A failure is fixed, never skipped.
7. **In the game,** by the maintainer, with `npm run link -- <mod>` and any `<mod>_*.zip` moved out of the mods folder: the settings
   show their names and descriptions, and the changed behaviour works (for Bulk Materials: an assembler on gears shows the
   multiplied output and the right time, with and without Space Age).
8. **Commit** `Release <mod> <version>` on the release branch. No tag: the workflow makes it. Push the branch with `/agni:push`.
9. **What's left for the maintainer:** merge the pull request into `main`, then on GitHub Actions, Release, Run workflow with the mod
   picked (a dry run first if anything in the workflow changed). It tags `<mod>/v<version>`, runs the tests and publishes the GitHub
   Release with `<mod>_<version>.zip`. Then upload that zip to https://mods.factorio.com/.
