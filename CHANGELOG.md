# Changelog

## 0.5.0: opt-in `oxlint-gui-app.json` (no className/style in gui apps)

- New: `oxlint-gui-app.json`, two standard oxlint rules (`react/forbid-dom-props`, `react/forbid-component-props`, forbidding `className` and `style`). Opt-in: an app on `@shcallaway/gui` lists it as the second `extends` entry of the `.oxlintrc.json` stub; `verify` accepts that entry and nothing else. No change for repos that don't opt in.

## 0.4.0: remove the temporary tier C baseline option

- Removed: `temporaryBaseline` in `lint-budget.json`. Every adopted repo is at a zero tier C
  baseline (djc was the last, 14,848 -> 0), so the escape hatch is gone. `verify` now fails on
  ANY `typedTierC` entry, with no flag to allow one, and on the `temporaryBaseline` key itself
  ("was removed: delete the key"). Repos must delete the flag when bumping.
- The nightly `audit-all` therefore reports any tier C baseline entry as drift (it runs
  `verify`); the temporary-baseline warning is gone. No rule changes, no new findings in code.

## 0.3.7: Python checks discover extensionless python-shebang scripts

- Fix: ruff, basedpyright and the inline-suppression scan only saw `*.py`, so extensionless
  scripts with a python shebang (hermes `docker/maintenance/hermes-*`, 14 files) were never
  linted and a `# noqa` in them went unflagged. The repo file list now includes every
  tracked (or untracked-not-ignored) extensionless file whose first line is a python shebang;
  they are passed to `ruff check`, `ruff format` and `ruff check --fix` explicitly, added to the
  basedpyright `include`, and scanned for suppressions. Python-source detection (skip Python
  checks when none) counts them too. No per-repo override, no rule changes.
- New findings when run against every python-bearing shcallaway repo (0.3.6 vs 0.3.7): only
  `hermes` changes (14 scripts): ruff +1263 diagnostics (mostly W505 doc-length, T201, ANN001),
  ruff format 14 more files unformatted, basedpyright +114 errors (mostly missing imports and
  Optional access), suppression scan +50 `noqa` findings. obsidian-mcp-server, djc,
  sentinelone-mcp-server, sazabi-blog-graphics, observability, matrix, chapter,
  google-drive-mcp-server, awesome-security-feeds and hermes-otel-plugin: no change (no such
  scripts).

## 0.3.6: basedpyright excludes node_modules; no Python source, no Python checks

- Fix (0.3.5 regression): rebasing `include: ["."]` to the repo root made basedpyright scan
  `node_modules`, so TS repos failed on bundled `.py` files (katex: 394 errors). The merged
  pyright config now sets `exclude` (`**/node_modules`, `**/.venv`, `**/venv`, `**/__pycache__`,
  `**/.git`, `**/dist`, `**/build`, plus every path the shared oxlint config ignores),
  rebased to the repo root like `include`. This is a fix, not a loosening: Python repos are
  type-checked exactly as before.
- Fix: `check` and `fix` skip ruff and basedpyright when the repo has no Python source of its
  own (no tracked or untracked-not-ignored `.py` outside ignored directories) instead of
  running them on nothing. `verify` is unchanged.

## 0.3.5: Python S311 off, React incompatible-library off, basedpyright checks the repo

- `ruff.toml` ignores `S311` (standard pseudo-random generators). It flags every use of
  `random`, including shuffles and retry jitter; secure randomness uses `secrets`, and the
  rule cannot tell the two apart. `S602`, `S604`, `S605` and `S607` stay on.
- `oxlint.json` turns `react(incompatible-library)` off. It is only meaningful under React
  Compiler; no consumer uses it. This only loosens rules: no repo needs a fix.
- Fix: `shcallaway-lint check` wrote the merged pyright config into a tmp dir, so
  `include: ["."]` resolved against the tmp dir and basedpyright checked nothing. Path
  settings (`include`, `extraPaths`, `stubPath`, `venvPath`, environment roots) are now
  rebased to absolute repo-root paths. Python repos may see new basedpyright findings.
  Repos must refresh `ruff.toml` and `lintVersion`/pins when they bump (`verify` compares the file hash).

## 0.3.4: `sst.config.ts` is ignored

- `oxlint.json` ignores `**/sst.config.ts`. SST runs that file against its own platform
  source (`.sst/platform`), which does not compile under the strict shared tsconfig
  (`verbatimModuleSyntax`, `exactOptionalPropertyTypes`, `noImplicitOverride`), and `verify`
  forbids a tsconfig that weakens those flags. So the file could be neither type-checked
  nor linted by type. SST validates it when it loads it. This only loosens a rule: no repo
  needs a fix. A repo that kept a `tsconfig.sst.json` just for this file deletes it.

## 0.3.3: Python S603 off

- `ruff.toml` ignores `S603` (`subprocess` call: check for execution of untrusted input).
  It fires on every list-argv `subprocess` call, trusted or not, and ruff's docs call it a
  review prompt, not a defect. `S602`, `S604`, `S605` and `S607` stay on: they catch the real
  risks (`shell=True`, shell-like calls, partial executable paths). This only loosens a
  rule: no repo needs a fix. Repos that adopted an earlier version must refresh `ruff.toml`
  and the `lintVersion`/pins when they bump (`verify` compares the file hash).

## 0.3.2: Python `max-args` is 8

- `ruff.toml` sets `[lint.pylint] max-args = 8` (ruff's default is 5). MCP tool handlers
  take the framework-injected `service` and `user_google_email` before the tool's own
  arguments, and those arguments are the tool's public schema. This only loosens a rule:
  no repo needs a fix. Repos that adopted 0.3.1 must refresh `ruff.toml` and the
  `lintVersion`/pins when they bump (`verify` compares the file hash).
- CHANGELOG.md was emptied by #13; restored.

## 0.3.1: package-release packs after the build

- `package-release.yml` runs `npm pack --ignore-scripts`: the build step already made
  `dist`, and a `prepack` that rebuilds printed into the `--json` result and failed the release.
  A package's `build` must therefore produce everything its `files` lists.

## 0.3.0: one release method, Bun version from the repo

- `checks.yml` no longer takes `bun-version` (passing it is an error). The Bun
  version is read from the repo: `packageManager` (`bun@x.y.z`), else
  `.bun-version`, else the latest stable 1.x. This fixes callers that fell back to
  Bun 1.3.14, which cannot read Bun 1.4 lockfiles.
- `checks.yml` no longer passes `GH_PACKAGES_TOKEN`; callers drop `packages: read`.
- New reusable `package-release.yml`: the single release method for every public
  package. A `v<version>` tag runs check, build and `npm pack`, and attaches
  `<name>-<version>.tgz` (plus extra assets) to the GitHub Release. No npm publish,
  no GitHub Packages; this package's `publishConfig` and `.npmrc` are gone. Versions
  already on GitHub Packages are left in place. Documented in the README, Releasing.

## 0.2.0: zero exceptions

Goal: no written exceptions in any shcallaway repo. A rule that does not fit is
fixed once, here, never per line or per repo.

- `verify` fails on ANY inline suppression (`oxlint-disable*`, `@ts-expect-error`,
  `@ts-ignore`, `@ts-nocheck`, `eslint-disable`, `biome-ignore`, `# noqa`,
  `# type: ignore`, `# pyright:`), with or without a reason. There is no escape hatch.
- The per-repo suppression budget is removed (`suppressions` in `lint-budget.json`
  is now an error). `lint-budget.json` is `{ "version": 1 }`.
- Tier C baselines (`typedTierC`) must be empty. A repo with a burn-down card still
  open sets `"temporaryBaseline": true`; the nightly audit lists such repos and fails
  when the flag is newly set. The flag is removed when the baseline reaches zero.
- Rules changed centrally, with the evidence (44 `complexity`, 24 `max-lines-per-function`,
  16 `max-params`, 8 `max-depth` hits across x-mcp-server, gui, linkedin, apple-health,
  imessage when 0.1.7 was measured without their disables):
  - `complexity` 15 -> 30, `max-lines-per-function` 120 -> 200, `max-params` 4 -> 6,
    `max-depth` 4 -> 5: size limits now flag outliers instead of routine code.
  - `import/no-unassigned-import` allows `@shcallaway/mcp-kit/telemetry/register` and
    `/telemetry/standalone`: a preload whose purpose is its side effect (5 repos disabled it).
  - `react/set-state-in-effect` off: flags fetch-on-mount, the normal pattern without a
    query library (3 disables in x-mcp-server).
  - `jsx-a11y/prefer-tag-over-role` off: design-system primitives set a role on a
    polymorphic element by contract (7 disables in gui); other jsx-a11y rules stay.
