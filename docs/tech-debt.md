# Tech debt

What works but breaks a current standard, or should be simpler. New work must not add to it. An item is taken when its file is
being changed anyway, and removed when it is fixed. Bugs and wanted changes are in [known-issues.md](known-issues.md).

- [ ] **`package.json`, no `verify` script:** the shared rules name one command for every check, `npm run verify`. Here `npm test`
      is that check. Wanted: `"verify": "npm test"`, and the docs that name `npm test` as the full check updated. (2026-12-01)
- [ ] **Action versions** (`.github/workflows/`): the actions use major tags; the shared rule takes the newest release at least 14
      days old, and pins an action not made by GitHub to its commit. Wanted: the workflows moved to the rule in one change.
      (2026-12-01)
