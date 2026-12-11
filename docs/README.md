# Docs

What each document is for.

| Document | What it holds |
| --- | --- |
| [../README.md](../README.md) | The mods, and how to get them |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | How to build and test them, the checks and releases |
| [roadmap.md](roadmap.md) | Future work, with what's known and what's open |
| [known-issues.md](known-issues.md) | Bugs and wanted changes, logged for later |
| [tech-debt.md](tech-debt.md) | What works but breaks a current standard |
| [owner-actions.md](owner-actions.md) | What waits on the maintainer: settings, decisions |
| [guides/releasing.md](guides/releasing.md) | A release of one mod: the version, the gate, the maintainer's runs |
| [factorio-updates/](factorio-updates/) | `api-diff` reports, one per Factorio version change |

## Where each process is written down

When a process changes, every place that describes it changes in the same commit (the shared docs rule).

| Process | Written down in |
| --- | --- |
| Testing, the smoke run | `CONTRIBUTING.md`, `CLAUDE.md` (Commands), `package.json` |
| A release | [guides/releasing.md](guides/releasing.md), the shared `/agni:release` skill, `.github/workflows/release.yml` |
| A new mod | The `/new-mod` skill, `CLAUDE.md` (Invariants) |
| A thumbnail | The `/thumbnail` skill, `scripts/lib/thumbnail.mjs` |
| A new Factorio version | `CLAUDE.md` (Invariants), `.claude/rules/lua.md` |
| Player-facing text | `.claude/rules/writing.md` |
| Logging a bug for later | The shared `/agni:log-issue` skill, [known-issues.md](known-issues.md) |
