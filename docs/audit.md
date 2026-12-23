# The CLI and the nightly audit

```
shcallaway-lint check     # verify, oxfmt --check, oxlint --deny-warnings,
                          # typed oxlint, tsc, knip   (Python: ruff, basedpyright)
shcallaway-lint verify    # anti-tamper and repo rules only; no installs needed
shcallaway-lint fix       # safe autofixes
shcallaway-lint pin       # the package version this repo follows
shcallaway-lint audit     # one repo, nightly mode (see below)
shcallaway-lint audit-all # every repo of the owner, from one machine (see below)
```

`check` runs `verify` first and fails on any finding. The typed pass fails when
it examined fewer files than the syntax pass, which means some files sit outside
every tsconfig and their typed rules never ran.

## What `verify` rejects

- a local oxlint config that is not the exact stub (no local rules, overrides or
  ignore paths), a local oxfmt config that differs from the package, any
  Biome/ESLint/Prettier config or dependency, knip options that hide findings
- a tsconfig that does not extend the shared base, or weakens any strict flag
- `build`, `check` or `lint` scripts that differ from the canonical ones
- `patchedDependencies`, `patches/` for the tools, `overrides` or `resolutions`
  of the tools, a non-exact package version, a lockfile or installed version
  that differs from `package.json`
- any inline suppression: `oxlint-disable*`, `@ts-expect-error`, `@ts-ignore`,
  `@ts-nocheck`, `eslint-disable`, `biome-ignore`, `# noqa`, `# type: ignore`,
  `# pyright:` (no budget, no reasoned exception)
- any `typedTierC` entry (the baseline must be empty, no flag allows one), the removed
  `temporaryBaseline` flag, and the removed `suppressions` key
- unit-test files, test-runner imports, dependencies, configs and scripts
- Python: a `ruff.toml` whose hash differs from the package copy, local tool
  config in `pyproject.toml`, a `pyrightconfig.json` that weakens rules


## Nightly audit

There is no GitHub Actions audit and no audit token. A scheduled job on one
machine runs `shcallaway-lint audit-all` every night, using that machine's own
`gh` login. For every non-archived, non-fork repo it clones `main` (depth 100)
and reports a repo when any of these drifted from this package:

- `verify` fails: a loosened lint, format or tsconfig config, a changed
  `build`/`check`/`lint` script (the build gate), an inline suppression,
  tool overrides or patches
- it pins an older `@shcallaway/lint` than the latest
- any `lint-budget.json` count went up in the last 30 hours, or any tier C baseline entry exists (`verify` rejects it)
- no workflow calls `checks.yml` any more, or its SHA pin is not a full SHA,
  its `# vX.Y.Z` comment differs from the package pin, or the SHA is not the
  commit of that tag
- (once `REQUIRE_ADOPTION=true`) it has no `lint-budget.json`, or it was
  deleted (a deleted file is always red)

Exit code: 0 clean, 1 a repo drifted, 2 the audit itself broke (clone or `gh`
failure). Repos that have not adopted the package are warnings on stderr until
`REQUIRE_ADOPTION` is flipped. The full `check` (lint, types, knip) is each
repo's own CI job; the audit only looks for drift. `shcallaway-lint audit` is
the single-repo version (verify + check + the same drift checks).

