# Releasing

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
