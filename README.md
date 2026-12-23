# @shcallaway/lint

@shcallaway/lint is a shared lint, format and typecheck setup for TypeScript and Python repos, shipped as one pinned package and one reusable GitHub Actions workflow.

[![CI](https://github.com/shcallaway/lint/actions/workflows/ci.yml/badge.svg)](https://github.com/shcallaway/lint/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/shcallaway/lint)](https://github.com/shcallaway/lint/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

```text
$ shcallaway-lint verify
src/demo.ts:1: [suppression] inline suppression: no exceptions are allowed. Fix the code; if the rule is wrong for a whole pattern, change it in shcallaway/lint
verify: 1 problem(s)
```

```sh
npm i -D -E https://github.com/shcallaway/lint/releases/download/v0.5.0/shcallaway-lint-0.5.0.tgz
```

## Install

Pin the release tarball. No registry, `.npmrc` or token is involved:

```sh
npm i -D -E https://github.com/shcallaway/lint/releases/download/v0.5.0/shcallaway-lint-0.5.0.tgz
# or: bun add -d -E <the same URL>
```

The URL is the pin. `shcallaway-lint verify` accepts an exact version or exactly this URL, never `^` or `~`. Commit the lockfile.

## Usage

Add the stub configs, then run the checks:

```sh
echo '{"extends": ["./node_modules/@shcallaway/lint/oxlint.json"]}' > .oxlintrc.json
echo '{"version": 1}' > lint-budget.json
npx shcallaway-lint check   # verify, format, lint, typed lint, tsc, knip (Python: ruff, basedpyright)
npx shcallaway-lint fix     # safe autofixes
```

In CI, call the reusable workflow. The job is named `checks`:

```yaml
jobs:
  checks:
    uses: shcallaway/lint/.github/workflows/checks.yml@<full commit sha> # vX.Y.Z
    permissions: { contents: read }
```

Step-by-step adoption for an existing repo is in [docs/adopt.md](docs/adopt.md).

## How it works

The package carries the rule sets and the `shcallaway-lint` CLI. A repo owns only small stub files that extend the package, so nobody can loosen a rule locally. `check` runs `verify` first, which fails on any local rule override, any inline suppression (`oxlint-disable`, `@ts-ignore`, `# noqa` and the rest), a weakened tsconfig, and tool versions that differ from the pin. Then it runs Oxfmt, Oxlint, type-aware Oxlint, `tsc` and knip. The CLI, the `verify` rules and the nightly drift audit are described in [docs/audit.md](docs/audit.md).

| File | Purpose |
| --- | --- |
| `oxlint.json` | Syntax rules; the only place ignore paths live |
| `oxlint-typed.json` | Type-aware rules, chosen by name so an Oxlint upgrade cannot add more silently |
| `oxlint-typed-c.json` | Stricter rules (`no-unsafe-*`, `strict-boolean-expressions`); the target is zero findings |
| `oxlint-gui-app.json` | Optional: bans `className` and `style` on JSX elements for apps built on [`@shcallaway/gui`](https://github.com/shcallaway/gui) |
| `oxfmt.json` | Formatter options: 2 spaces, 80 columns, double quotes, sorted imports |
| `tsconfig/{node,bun,web}.json` | Strict base config plus `types` for Node, Bun or the DOM |
| `ruff.toml`, `pyrightconfig.json` | Python rules; repos copy `ruff.toml` unchanged |
| `.github/workflows/checks.yml` | The reusable workflow |

## Limitations

- There are no exceptions by design. A rule that is wrong for a whole pattern is changed once in this package; a repo cannot opt out.
- Only TypeScript, JavaScript and Python are covered. Shell and Go have no shared config yet.
- It is opinionated and tuned to the author's repos. Expect to fix code, not to adjust rules, when you adopt it.
- Unit tests are rejected on purpose: `verify` fails on test files, test runners and `test` scripts. Don't adopt it if you want those.
- Releases are GitHub Release tarballs only. Nothing is published to npm.

## Configuration

| File in your repo | Purpose |
| --- | --- |
| `.oxlintrc.json` | Exactly one `extends` entry pointing at the package; no local rules |
| `tsconfig.json` | Extends `@shcallaway/lint/tsconfig/node.json`, `bun.json` or `web.json` |
| `lint-budget.json` | `{"version": 1}`; Python-only repos also set `lintVersion` |
| `knip.json` | Optional; only `entry` and `project`, never `ignore*` options that hide findings |

## Development

```sh
npm ci
npm run build
```

`npm run build` compiles the CLI and runs the package's own `check` on itself. Releases are tag-driven: see [docs/releasing.md](docs/releasing.md). PRs welcome; open an issue first for big changes.

## Status

Actively maintained.

---

Built by [Sherwood Callaway](https://sherwoodcallaway.com). [MIT licensed](LICENSE).
