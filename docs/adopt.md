# Adopt it in a repo

Work on a branch and open one PR. Never write unit tests.

1. **Measure first.** On current `main`, install the package (step 2), then run
   `npx shcallaway-lint check` and keep the per-step counts (format, syntax,
   typed A+B, tier C, tsc, knip, ruff, pyright). Put them in the PR description.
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
7. **Tier C baselines:** the target is zero and there is no baseline. Run
   `npx shcallaway-lint check`; it prints each tier C rule's count. Fix them
   all before adopting. `typedTierC` must be empty (or absent), and `verify`
   fails on any entry; there is no flag to allow one.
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
10. **Agent rule (optional):** if coding agents work in the repo, add one paragraph to AGENTS.md:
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
13. **Lessons from earlier rollouts (read before a hard repo):**
    - **Pin the latest release**, not an older version you were told to use: the nightly audit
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
    - **Live smoke is part of done.** Record the URL and result in the PR; if the
      host is not reachable from where you work, say so rather than claiming it passed.
    - **Known rule friction, report it in the PR body, never disable per repo:**
      `control-has-associated-label` cannot see text inside design-system
      components; `react/style-prop-object` flags expo-status-bar's `style="auto"`;
      `consistent-function-scoping` fits classic scripts badly.

