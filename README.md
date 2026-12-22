# @shcallaway/lint

One strict, shared lint, format and typecheck setup for every shcallaway repo,
shipped as a pinned package plus one reusable CI workflow, and enforced three
ways: inside each repo's `build` (a red tree never deploys), as the `checks` CI
job on every push, and by a nightly audit from this repo that agents can't edit
from inside the repos.

- **TypeScript / JavaScript:** Oxlint (syntax rules), type-aware Oxlint
  (tier A + B rules by name), Oxfmt, TypeScript 7, knip.
- **Python:** ruff (lint + format) and basedpyright (`standard`).
- **Rules about the rules:** there are no exceptions: `verify` rejects every inline
  suppression, and a tier C baseline is allowed only with the temporary flag
  `temporaryBaseline` until the repo's burn-down lands; no unit tests, ever.

Design and rollout: Obsidian `Projects/Linting/Plan`.

## What is in the package

| File                              | Purpose                                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `oxlint.json`                     | syntax rules (categories correctness, suspicious, perf at error, plus the named rules); the only place ignore paths live       |
| `oxlint-typed.json`               | type-aware rules, tier A (the 15 Sazabi picks) and tier B, chosen by name so an Oxlint upgrade cannot silently add more        |
| `oxlint-typed-c.json`             | tier C rules (`no-unsafe-*`, `strict-boolean-expressions`, ...): not blocking, held to per-repo baselines that can only shrink |
| `oxfmt.json`                      | Oxfmt options: 2 spaces, 80 columns, double quotes, trailing commas, semicolons, sorted imports                                |
| `tsconfig/{node,bun,web}.json`    | strict base (`base.json`) plus `types` for Node, Bun or the DOM                                                                |
| `ruff.toml`, `pyrightconfig.json` | Python rules; repos copy `ruff.toml` unchanged (compared by hash)                                                              |
| `python/requirements.txt`         | pinned ruff and basedpyright                                                                                                   |
| `shcallaway-lint`                 | the CLI (`check`, `verify`, `fix`, `pin`, `audit`)                                                                             |
| `.github/workflows/checks.yml`    | the reusable workflow, one job named `checks`                                                                                  |

Tool versions are exact pins in this package's `package.json` (oxlint,
oxlint-tsgolint, oxfmt, typescript, knip) and `python/requirements.txt`. Repos
get them transitively; they never choose their own.

Left out on purpose: `noPropertyAccessFromIndexSignature` (churn, no safety
gain). Shell and Go: run `shellcheck --severity=warning` on `*.sh`; Go uses
`gofmt`, `go vet` and golangci-lint `staticcheck` (these have no shared config
in v1; the repo card wires them into its own CI). Swift: SwiftLint `--strict`
and warnings as errors in the existing macOS build.

## Adopt it in a repo (recipe for a repo card)

Work on a branch, open one PR. Never write unit tests.

1. **Measure first.** On current `main`, install the package (step 2), then run
   `npx shcallaway-lint check` and keep the per-step counts (format, syntax,
   typed A+B, tier C, tsc, knip, ruff, pyright). Post them on the card.
2. **Install the pinned package** (TypeScript repos):
   - Install from the public release tarball (no registry, `.npmrc` or token):
     `npm i -D -E https://github.com/shcallaway/lint/releases/download/v<version>/shcallaway-lint-<version>.tgz typescript@<the version this package pins>`
     (or `bun add -d -E ...`). The URL is the pin: `verify` accepts an exact
     version or exactly this URL, never `^` or `~`. Commit the lockfile. `typescript` must be listed only if scripts use `tsc`; if listed
     it must equal the package's pin. One exception: a repo that lists a declaration bundler needing the TypeScript 5 API
     (`tsup`, `rollup-plugin-dts` or `dts-bundle-generator`) may list a different `typescript` devDependency for that bundler only.
     `verify` then checks that this package's own `tsc` still resolves the pinned version (a nested copy) and prints a
     `warning:` line naming the exception, which the nightly audit shows.
   - Remove Biome, ESLint, Prettier and their configs, dependencies and
     scripts. `verify` fails if they return.
3. **Stub configs** (the only config a repo owns):
   - `.oxlintrc.json`: exactly `{"extends": ["./node_modules/@shcallaway/lint/oxlint.json"]}`
     (use `../` prefixes in nested packages). No local `rules`, `overrides` or
     `ignorePatterns`.
   - `tsconfig.json`: `"extends": "@shcallaway/lint/tsconfig/node.json"` (or
     `bun.json`, `web.json`). Local files may add `include`, `outDir`, `paths`
     and so on, but not weaken any strict flag.
   - `lint-budget.json`: `{"version": 1}`.
   - `knip.json` only if knip needs `entry`/`project`; `ignore*` options that
     hide findings are rejected by `verify`.
4. **Canonical scripts** in `package.json`:
   ```json
   "build": "shcallaway-lint check && <the old build command>",
   "lint": "shcallaway-lint check",
   "check": "shcallaway-lint check"
   ```
   A repo with no build still gets `"build": "shcallaway-lint check"`. Railway
   and Vercel run `build`, so a red tree never deploys. Remove any `test`
   script.
5. **Reformat first, in its own commit** (autofix only):
   `npx shcallaway-lint fix` (`oxfmt --write`, `oxlint --fix`, `ruff --fix` and
   `ruff format`). Commit formatting separately from fixes so the diff reads.
6. **Fix the rest by hand** with real fixes: parse at boundaries (zod), typed
   wrappers, await or handle promises. No `void`, `!`, casts or inline disables:
   `verify` rejects every inline suppression (`oxlint-disable*`,
   `@ts-expect-error`, `@ts-ignore`, `# noqa`, `# pyright: ignore`, ...), with
   or without a reason. If a rule is wrong for a whole pattern, say so in the PR
   body; it is changed once in this package, never per line or per repo.
7. **Tier C baselines:** the target is zero. Run `npx shcallaway-lint check`; it
   prints each tier C rule's count. Fix them. If the repo's burn-down card is
   still open, put the current numbers under `typedTierC` (rule name without
   `typescript/`) and set `"temporaryBaseline": true`; they may only go down, and
   the flag is removed when they reach zero (`verify` fails on a non-empty
   baseline without the flag, and on the flag with an empty baseline).
8. **CI:** replace the repo's lint/typecheck workflow with
   ```yaml
   jobs:
     checks:
       uses: shcallaway/lint/.github/workflows/checks.yml@<full-sha> # vX.Y.Z
       with: { runtime: bun } # or node
       permissions: { contents: read }
   ```
   The Bun version is never an input: the workflow reads `packageManager`
   (`"bun@1.4.5"`) from `package.json`, else `.bun-version`, else the latest
   stable 1.x. Do not pass `bun-version`.
   The required status context is `checks / checks`. The repo is public and the
   package is fetched from the release tarball: no `.npmrc`, registry auth or
   `packages: read`.
9. **Python repos:** copy `ruff.toml` from the package unchanged; optionally a
   `pyrightconfig.json` with only `include`, `extraPaths`, `stubPath`,
   `pythonVersion`, `venv*` or `executionEnvironments` (never rule overrides);
   `pip install -r node_modules/@shcallaway/lint/python/requirements.txt`. A
   Python-only repo has no `package.json`: set `"lintVersion"` in
   `lint-budget.json` to the package version, and the workflow installs that CLI.
10. **Agent rule:** one paragraph in AGENTS.md (added from chat, not by workers):
    "Lint rules, budgets and tsconfig strictness aren't yours to change. Fix
    the code. If a rule is wrong, say so in the PR body."
11. **Verify:** `npm run build` green, `shcallaway-lint check` green, CI green,
    then a live smoke after merge (app URL, MCP `/health`, CLI `--help`).
12. **MCP repos (telemetry):** do not keep a local copy of the OpenTelemetry
    setup. Install `@shcallaway/mcp-kit` from its public release tarball
    (`bun add -E https://github.com/shcallaway/mcp-kit/releases/download/v<version>/shcallaway-mcp-kit-<version>.tgz`)
    and import `@shcallaway/mcp-kit/telemetry` (or the opt-in preload
    `@shcallaway/mcp-kit/telemetry/register`). A service that cannot depend on
    the package (a bundle, a sidecar) uses the single-file build instead:
    `@shcallaway/mcp-kit/telemetry/standalone`, also attached to every mcp-kit
    release as `mcp-kit-telemetry.mjs`; it needs the OTel dependencies listed in
    its header. Telemetry turns on with `OTEL_EXPORTER_OTLP_ENDPOINT`. Delete
    the repo's own telemetry files in the same PR.
13. **Lessons from waves 0-3 (read before a hard repo):**
    - **Pin the latest release**, not the version a card names: the nightly audit
      flags older pins, and an older `checks.yml` cannot read a newer Bun lockfile.
      Update every workflow that calls `checks.yml` (SHA and `# vX.Y.Z` comment) together.
    - **Fix type resolution before counting tier C.** A tsconfig that no longer
      finds `@types/bun` or `@types/node` turns `Bun`, `process` and framework
      types into `any` and inflates `no-unsafe-*` by thousands. Add the types
      packages, extend the shared tsconfig, then re-measure.
    - **knip** needs `knip.json` with `entry` (and `project`) for repos whose
      entry points are not in `package.json` (daemons, `api/*.ts`, scripts,
      extensions). It can crash in a small sandbox (Node cannot allocate the oxc
      buffer): run `bun --bun x knip` locally; CI is the reference.
    - **Vendored telemetry**: replace it with `@shcallaway/mcp-kit` (step 12) and
      fix Dockerfiles and `--preload` flags in the same PR.
    - **Boundaries**: parse API responses, stored state and env with zod rather
      than casting; list each resulting behavior change in the PR body.
    - **Split big files** for `max-lines`/complexity without changing markup;
      keep generated files out of the lint path by renaming them (`*.gen.ts`).
    - **Classic browser scripts** (no modules): wrap each in an IIFE that takes
      `document` as a parameter so top-level names do not collide across scripts.
    - **Live smoke is part of done.** Record the URL and result on the card; if the
      host sits behind the tailnet or a pending Railway approval, say so rather than
      claiming it passed.
    - **Known rule friction, tell the lint owner, never disable per repo:**
      `control-has-associated-label` cannot see text inside design-system
      components; `react/style-prop-object` flags expo-status-bar's `style="auto"`;
      `consistent-function-scoping` fits classic scripts badly.

## The CLI

```
shcallaway-lint check     # verify, oxfmt --check, oxlint --deny-warnings,
                          # typed oxlint, tsc, knip   (Python: ruff, basedpyright)
shcallaway-lint verify    # anti-tamper and repo rules only; no installs needed
shcallaway-lint fix       # safe autofixes
shcallaway-lint pin       # the package version this repo follows
shcallaway-lint audit     # one repo, nightly mode (see below)
shcallaway-lint audit-all # every repo of the owner, from the host (see below)
```

`check` runs `verify` first and fails on any finding. The typed pass fails when
it examined fewer files than the syntax pass, which means some files sit outside
every tsconfig and their typed rules never ran.

### What `verify` rejects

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
- a non-empty `typedTierC` baseline without `"temporaryBaseline": true`, the flag
  with an empty baseline, and the removed `suppressions` key
- unit-test files, test-runner imports, dependencies, configs and scripts
- Python: a `ruff.toml` whose hash differs from the package copy, local tool
  config in `pyproject.toml`, a `pyrightconfig.json` that weakens rules

## Nightly audit

There is no GitHub Actions audit and no audit token. A Hermes cron on the
Hermes host runs `shcallaway-lint audit-all` every night, using the host's own
`gh` login. For every non-archived, non-fork repo it clones `main` (depth 100)
and reports a repo when any of these drifted from this package:

- `verify` fails: a loosened lint, format or tsconfig config, a changed
  `build`/`check`/`lint` script (the build gate), an inline suppression,
  tool overrides or patches
- it pins an older `@shcallaway/lint` than the latest
- any `lint-budget.json` count went up, or `temporaryBaseline` was newly set, in the last 30 hours
- (warning only) the repo still carries a temporary tier C baseline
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

## Releasing (every public shcallaway package, one method)

Every public package (`@shcallaway/lint`, `mcp-kit`, `gui`, `approvals-protocol`,
and any future one) is released the same way. There is no npm publish and no
GitHub Packages: a package is a GitHub Release with `<name>-<version>.tgz`
attached (`@shcallaway/lint` -> `shcallaway-lint-0.3.0.tgz`).

**Versioning: tags, not changesets.** `package.json` `version` is the source of
truth, SemVer (a prerelease such as `4.0.0-next.6` is fine and is marked as a
prerelease). The git tag is `v<version>` and must match it.

1. Bump `version` in `package.json` and add a `## <version>` section to
   `CHANGELOG.md` (it becomes the release notes). For this repo, a release that
   adds a rule ships only once every repo's census is zero.
2. `npm run build` locally, commit, open a PR, merge to `main`.
3. Tag the merge commit `vX.Y.Z` and push the tag.
4. The package's `release.yml` runs on that tag. It is only this:
   ```yaml
   on:
     push:
       tags: ["v*.*.*"]
   jobs:
     release:
       uses: shcallaway/lint/.github/workflows/package-release.yml@<full-sha> # vX.Y.Z
       permissions: { contents: write }
       with:
         runtime: node # or bun
         # optional: extra-build: npm run build:standalone
         #           extra-assets: dist/standalone/mcp-kit-telemetry.mjs
   ```
   The workflow fails unless the tag equals `v<version>`, then installs from the
   lockfile, runs `shcallaway-lint check` and the build, runs `npm pack --ignore-scripts`
   (so `build` must produce everything in `files`), and
   creates the GitHub Release with the tarball (plus any `extra-assets`).
5. Consumers pin the exact tarball URL, no `^` or `~`, no `.npmrc`, no registry
   auth, no `packages: read`:
   `https://github.com/shcallaway/<repo>/releases/download/v<version>/<name>-<version>.tgz`
   where `<name>` is the package name without the scope, `@shcallaway/gui` ->
   `shcallaway-gui` (`npm pack` names it that way).
6. Open bump PRs across the consumers with the new URL (and, for `checks.yml`
   or `package-release.yml`, the full SHA of the tagged commit).

Old versions already on GitHub Packages stay where they are; nothing new is
published there.

This repo dogfoods itself: `npm run build` compiles the CLI, then runs its own
`check`. Its CI job is also called `checks`.
