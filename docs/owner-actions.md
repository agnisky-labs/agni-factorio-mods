# Owner actions

Things only the maintainer can do or decide. Bugs go in [known-issues.md](known-issues.md); this list is for what waits on a
person, not on code. Each item: `- [ ] **Where:** what is needed, why, and the choices (including "no change"). (Raised
YYYY-MM-DD.)` A done item is removed; a "no change" decision moves to Decided as one line with the reason. This repository is
public: nothing private goes here.

## In GitHub

- [ ] **Repository settings:** turn on "Automatically delete head branches" (Settings, General, Pull Requests), so a merged
  branch goes by itself. Choices: turn it on; no change. (Raised 2026-12-01.)
- [ ] **A ruleset for `main`** (the workspace's rule register, row N5: the maintainer chose it on 2026-12-02; the repository is
  public, so GitHub's free plan allows it). In Settings, Rules, Rulesets: New ruleset, New branch ruleset. Name it `main`, set
  Enforcement status to Active, and under Target branches add the default branch. Turn on: Restrict deletions; Require a pull
  request before merging (0 required approvals); Require status checks to pass, adding `Tests and zips`, `Lua lint`,
  `Load in Factorio (base)` and `Load in Factorio (space-age)`; Block force pushes. Leave the bypass list empty. Releases are
  unaffected: they publish a GitHub release with its tag, never a commit to `main`. Choices: create it; no change.
  (Raised 2026-12-02.)

## On this PC

- [ ] **Trust the folder:** open agni-factorio-mods once in Claude Code and accept the prompt to trust it. Until then a session
  started without that prompt ignores the project's allow rules. Choices: do it; no change. (Raised 2026-12-01.)

## Decided

None yet.
