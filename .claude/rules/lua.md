---
paths:
  - 'mods/**/*.lua'
  - 'mods/**/locale/**'
---

# Factorio mod Lua rules

The mods run in Factorio's settings, data and control stages (Lua 5.2).

**Never guess about the modding API. Look it up on https://lua-api.factorio.com**, at the version the mod targets
(`https://lua-api.factorio.com/<version>/`, for example `2.0.77`, or `latest` for current stable). That covers prototypes and
their properties, types, defaults, the runtime API, the data lifecycle (`/auxiliary/data-lifecycle.html`) and file formats
(`/auxiliary/changelog-format.html`, `/auxiliary/mod-structure.html`). Read the page, or the machine-readable
`prototype-api.json` / `runtime-api.json`, before writing code or text that depends on it, and say which page it came from.
For vanilla prototype names and values, read the game's own data (`npm run smoke -- --keep` leaves a `data-raw-dump.json`) or
its `data/` folder, not memory. If the docs don't answer it, say so and ask; don't fill the gap with an assumption.

- **Everything `local`.** A global in data stage is shared with every other mod. Functions too: `local function`.
- **Guard prototypes that may be absent.** Space Age, Quality and Elevated Rails are optional unless `info.json` requires them, and
  other mods can remove prototypes. Check `data.raw[type][name]` before indexing it; `mods["space-age"]` says what is active.
- **Change prototypes in place, don't replace them,** so other mods' changes survive. Changes that must see other mods' prototypes
  belong in `data-updates.lua` or `data-final-fixes.lua`.
- **Every setting has a locale name** in `locale/en/*.cfg` (`[mod-setting-name]`), and a description where the name isn't enough
  (`[mod-setting-description]`). `npm test` checks the names and that no locale key is left without its setting.
- **Startup settings are read once,** at the top of `data.lua`, through `settings.startup[name].value`.
- **A change a player can see** gets a line in `changelog.txt`, in the top section (see `CLAUDE.md`, "Invariants").

## Style

Code a person can pick up and work on, written the way the maintainer writes it (see `mods/bulk-materials/data.lua`).

- **4 spaces,** no tabs. Lines under 120 characters; a row of a data table may run longer, up to luacheck's 140.
- **Blank lines between steps.** A function reads as short paragraphs: look up, check, change, return. No solid blocks.
- **Spell out `if` blocks** over several lines. A one-line `if ... then return end` is fine for an early return; anything that
  does work gets its own lines.
- **Short comments.** `---` above a function or a group of settings, saying what it does in a line or two; `--` inside a function
  only where the code can't say why. No essays, no API links or design history in the code: those go in the commit message.
- **Names that say what things are.** `kit_available()` for a yes/no, `on_<event>` or `on_<thing>_command` for handlers. No
  abbreviations a reader has to decode.
- **Names and numbers used by more than one file** go in one module, `constants.lua`, `require`d as
  `require("__<mod>__.constants")`, not typed twice.
- **One order in `control.lua`:** constants and settings, then the mod's parts in labelled sections
  (`-- Section ---...`), and every `script.on_*` registration and `commands.add_command` together at the bottom.
- **One way to do a thing.** Repeated code becomes a small local function; a function with two jobs becomes two.

After a change: `npm test`. Behaviour in the data stage gets a test in `mods/<mod>/tests/`, against mock `data.raw` through
`scripts/lib/lua.mjs` (see the existing tests); behaviour in `control.lua` gets one through `runControl` in the same file,
which mocks only the runtime API the mods use so far, so extend the mock (from the API docs) when a mod needs more. When
Factorio is installed, `npm run smoke` loads the mod in the real game.
