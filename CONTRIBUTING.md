# Contributing to Factorio Mods

## Setup

Node 24, then `npm install`. The smoke tests need Factorio installed, with `FACTORIO_BIN` set to the game executable.

## Commands

```sh
npm run verify
npm run package -- bulk-materials
```

`npm run verify` runs the tests, the checks, every mod's zip, and the audit. Lua linting (luacheck) only runs on GitHub, with the
tests and a load of every mod in the game, on each pull request.

`npm run link -- bulk-materials` links the mod folder into `%APPDATA%\Factorio\mods` so the game loads it straight from here.
Move any `bulk-materials_*.zip` out of the mods folder while it's linked. `--unlink` removes the link.

`npm run smoke` loads every mod in Factorio and creates a save, using a temporary config so saves and the mod list aren't touched.
Set `FACTORIO_BIN` to the game executable. Add `--space-age` to load with Space Age.

`npm run thumbnail -- <mod>` builds `mods/<mod>/thumbnail.png` from the icon in `art/<mod>/icon.svg`, in the same style for
every mod. `art/<mod>/thumbnail.json` can set the icon's `size` and nudge it with `offsetX` and `offsetY`.

## Releasing

1. `npm run version -- bulk-materials patch` (or minor, major, x.y.z). This sets the version in `info.json` and adds a section
   to `changelog.txt`.
2. Fill in the changelog, then `npm run verify`.
3. Commit and merge to main.
4. On GitHub, Actions, Release, Run workflow, and pick the mod. It tags `bulk-materials/v<version>`, runs the checks, and
   creates the release with `bulk-materials_<version>.zip`. Select dry run to check everything without releasing.
5. Upload the zip to the mod portal.

The full steps: [docs/guides/releasing.md](docs/guides/releasing.md).

## New Factorio versions

`npm run api-diff -- <old> <new> bulk-materials` writes a report of the modding changes between two Factorio versions,
from the API docs and the game's changelog, starting with the ones that touch what the mod uses. Reports are kept in
[docs/factorio-updates](docs/factorio-updates/).

## Dependencies

Everything the project installs or runs from outside, and why. **A new one needs approval first:** the list is
`.claude/approved.json`. This section is written from that list by `npm run packages`, and `npm run check` fails when
something used isn't approved or this section is out of date.

<!-- agni-approved:start -->

**Development tools:**

| Name | Version | What for |
| --- | --- | --- |
| `@agni/dev-tools` | 1.16.0 | The shared check scripts, from the workspace's release on downloads.agnisky.com |
| `fengari` | 0.1.5 | Runs Lua in Node, so the scripts and tests read the mods' Lua files (scripts/lib/lua.mjs) |
| `fflate` | 0.8.4 | Zips a mod for release (scripts/lib/package.mjs) |
| `sharp` | 0.35.6 | Makes the mods' thumbnails (npm run thumbnail) |

**GitHub Actions:**

| Name | Version | What for |
| --- | --- | --- |
| `actions/cache` | v6.1.0 | Keeps the downloaded Factorio headless server between smoke-test runs |
| `actions/checkout` | v7.0.1 | Checks out the repository in CI |
| `actions/setup-node` | v7.2.0 | Installs Node in CI |
| `actions/upload-artifact` | v7.0.2 | Keeps the packaged mods' zips from a CI or release run |
| `leafo/gh-actions-lua` | v13.1.0 | Installs Lua 5.2 on the runner, for luacheck |
| `leafo/gh-actions-luarocks` | v6.1.1 | Installs LuaRocks on the runner, to install luacheck |

**Tools and other:**

| Name | Version | What for |
| --- | --- | --- |
| `agni@agni-workspace` |  | The shared skills, reviewers, and session checks, from the agni-workspace repository |
| `node` |  | Runs the shared scripts and hooks, and JavaScript tooling |

<!-- agni-approved:end -->
