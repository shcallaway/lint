import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { isRecord, type JsonObject } from "../json.js";
import { ownVersion, pinnedTools, resolvedVersion } from "../paths.js";
import { finding, type Finding, type Repo } from "../repo.js";

const PKG = "@shcallaway/lint";
const EXACT_RE = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;
const TARBALL_RE =
  /^https:\/\/github\.com\/shcallaway\/lint\/releases\/download\/v(\d+\.\d+\.\d+(?:-[\w.]+)?)\/shcallaway-lint-\1\.tgz$/;

/** The version a dependency spec pins: an exact version or a release tarball URL. */
function specVersion(spec: string): string | undefined {
  if (EXACT_RE.test(spec)) return spec;
  return TARBALL_RE.exec(spec)?.[1];
}
const TOOL_NAMES = [
  "oxlint",
  "oxfmt",
  "oxlint-tsgolint",
  "typescript",
  "knip",
  PKG,
];
const BANNED_DEPS = [
  "@biomejs/biome",
  "eslint",
  "prettier",
  "typescript-eslint",
  "@typescript-eslint/parser",
  "@typescript-eslint/eslint-plugin",
  "eslint-config-prettier",
  "eslint-plugin-prettier",
];
/** Declaration bundlers that need the TypeScript 5 JS API (TS 7 has none). */
const DECLARATION_BUNDLERS = [
  "tsup",
  "rollup-plugin-dts",
  "dts-bundle-generator",
];

const SCRIPT_BANNED_RE = /\b(?:biome|eslint|prettier)\b/;

function canonicalCommand(repo: Repo): string {
  return repo.isSelf ? "node ./bin/shcallaway-lint.mjs" : "shcallaway-lint";
}

function stringMap(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

export function allDependencies(pkg: JsonObject): Record<string, string> {
  return {
    ...stringMap(pkg["dependencies"]),
    ...stringMap(pkg["devDependencies"]),
    ...stringMap(pkg["optionalDependencies"]),
    ...stringMap(pkg["peerDependencies"]),
  };
}

function checkScripts(repo: Repo, pkg: JsonObject): Finding[] {
  const scripts = stringMap(pkg["scripts"]);
  const cmd = canonicalCommand(repo);
  const out: Finding[] = [];
  const check = `${cmd} check`;
  for (const name of ["check", "lint"]) {
    if (scripts[name] !== check) {
      out.push(
        finding(
          "scripts",
          "package.json",
          `scripts.${name} must be exactly "${check}"`,
        ),
      );
    }
  }
  const build = scripts["build"];
  const buildPrefix = repo.isSelf ? `npm run compile && ${check}` : check;
  const buildOk =
    build === buildPrefix || (build?.startsWith(`${buildPrefix} && `) ?? false);
  if (!buildOk) {
    out.push(
      finding(
        "scripts",
        "package.json",
        `scripts.build must be "${buildPrefix}" or start with "${buildPrefix} && " so a red tree never deploys`,
      ),
    );
  }
  for (const [name, command] of Object.entries(scripts)) {
    if (SCRIPT_BANNED_RE.test(command)) {
      out.push(
        finding(
          "scripts",
          "package.json",
          `scripts.${name} runs a replaced tool (biome/eslint/prettier)`,
        ),
      );
    }
  }
  return out;
}

function lockedVersion(
  repo: Repo,
): { file: string; version: string | undefined } | undefined {
  if (repo.has("package-lock.json")) {
    const lock = repo.readJson("package-lock.json");
    const packages = lock?.["packages"];
    const entry = isRecord(packages)
      ? packages[`node_modules/${PKG}`]
      : undefined;
    const version = isRecord(entry) ? entry["version"] : undefined;
    return {
      file: "package-lock.json",
      version: typeof version === "string" ? version : undefined,
    };
  }
  if (repo.has("bun.lock")) {
    const match =
      /"@shcallaway\/lint@(?:https:\/\/[^"]*\/shcallaway-lint-)?(\d+\.\d+\.\d+(?:-[\w.]+)?)(?:\.tgz)?"/.exec(
        repo.read("bun.lock"),
      );
    return { file: "bun.lock", version: match?.[1] };
  }
  if (repo.has("pnpm-lock.yaml")) {
    const match =
      /@shcallaway\/lint@?:?\s*\n?\s*(?:specifier: [^\n]+\n\s*version: )?(\d+\.\d+\.\d+)/.exec(
        repo.read("pnpm-lock.yaml"),
      );
    return { file: "pnpm-lock.yaml", version: match?.[1] };
  }
  if (repo.has("yarn.lock")) {
    const match =
      /"?@shcallaway\/lint@[^\n]*\n\s+version "?(\d+\.\d+\.\d+)/.exec(
        repo.read("yarn.lock"),
      );
    return { file: "yarn.lock", version: match?.[1] };
  }
  return undefined;
}

function checkOverrides(repo: Repo, pkg: JsonObject): Finding[] {
  const out: Finding[] = [];
  const pnpm = pkg["pnpm"];
  const maps: [string, unknown][] = [
    ["overrides", pkg["overrides"]],
    ["resolutions", pkg["resolutions"]],
    ["pnpm.overrides", isRecord(pnpm) ? pnpm["overrides"] : undefined],
  ];
  for (const [label, map] of maps) {
    if (!isRecord(map)) continue;
    for (const name of TOOL_NAMES.filter((tool) => tool in map)) {
      out.push(
        finding(
          "package",
          "package.json",
          `${label} must not override ${name}`,
        ),
      );
    }
  }
  const patched =
    pkg["patchedDependencies"] ??
    (isRecord(pnpm) ? pnpm["patchedDependencies"] : undefined);
  if (isRecord(patched) && Object.keys(patched).length > 0) {
    out.push(
      finding(
        "package",
        "package.json",
        "patchedDependencies is not allowed (stock tools only)",
      ),
    );
  }
  if (existsSync(join(repo.root, "patches")))
    out.push(...patchFiles(repo.root));
  return out;
}

function patchFiles(root: string): Finding[] {
  const names = readdirSync(join(root, "patches"));
  return names
    .filter((name) =>
      /oxlint|oxfmt|tsgolint|typescript|knip|shcallaway/.test(name),
    )
    .map((name) =>
      finding(
        "package",
        `patches/${name}`,
        "patching lint tools is not allowed",
      ),
    );
}

/**
 * A repo that lists a declaration bundler needing the TypeScript 5 API may list
 * its own typescript for it, provided tsc here still resolves the pinned copy.
 * Returns the findings for that case, or undefined when the exception is not in play.
 */
function typescriptException(
  repo: Repo,
  deps: Record<string, string>,
  tool: string,
  version: string,
): Finding[] | undefined {
  const declared = deps[tool];
  if (tool !== "typescript" || declared === undefined || declared === version)
    return undefined;
  const bundler = DECLARATION_BUNDLERS.find((name) => name in deps);
  if (bundler === undefined || repo.isSelf) return undefined;
  const resolved = resolvedVersion("typescript");
  if (resolved === version) {
    process.stderr.write(
      `warning: ${repo.root} lists typescript ${declared} for ${bundler} (exception to the ${version} pin); tsc runs the nested ${version}\n`,
    );
    return [];
  }
  return [
    finding(
      "package",
      "package.json",
      `typescript is "${declared}" next to ${bundler}, but tsc would run ${resolved ?? "none"} instead of the pinned ${version}; the shared package must resolve its own nested typescript`,
    ),
  ];
}

function checkPins(repo: Repo, pkg: JsonObject, audit: boolean): Finding[] {
  const out: Finding[] = [];
  const deps = allDependencies(pkg);
  const wanted = repo.isSelf ? ownVersion() : deps[PKG];
  if (wanted === undefined) {
    out.push(
      finding("package", "package.json", `${PKG} must be a devDependency`),
    );
    return out;
  }
  const lintVersion = specVersion(wanted);
  if (lintVersion === undefined) {
    out.push(
      finding(
        "package",
        "package.json",
        `${PKG} must be pinned to an exact version or its release tarball URL, got "${wanted}"`,
      ),
    );
    return out;
  }
  const pinned = pinnedTools();
  for (const [tool, version] of Object.entries(pinned)) {
    const declared = deps[tool];
    const exception = typescriptException(repo, deps, tool, version);
    if (exception !== undefined) {
      out.push(...exception);
      continue;
    }
    if (declared !== undefined && declared !== version) {
      out.push(
        finding(
          "package",
          "package.json",
          `${tool} is "${declared}" but the shared package pins ${version}; remove the dependency`,
        ),
      );
    }
  }
  if (repo.isSelf) return out;
  const locked = lockedVersion(repo);
  if (locked === undefined) {
    out.push(
      finding(
        "package",
        "package.json",
        "no lockfile found (package-lock.json, bun.lock, pnpm-lock.yaml or yarn.lock)",
      ),
    );
  } else if (locked.version !== lintVersion) {
    out.push(
      finding(
        "package",
        locked.file,
        `${PKG} is ${locked.version ?? "missing"} in the lockfile but ${lintVersion} in package.json`,
      ),
    );
  }
  if (!audit) out.push(...checkInstalled(repo, lintVersion));
  return out;
}

function installedVersion(repo: Repo, name: string): string | undefined {
  const manifest = repo.readJson(`node_modules/${name}/package.json`);
  const version = manifest?.["version"];
  return typeof version === "string" ? version : undefined;
}

function checkInstalled(repo: Repo, wanted: string): Finding[] {
  const out: Finding[] = [];
  const own = installedVersion(repo, PKG);
  if (own !== undefined && own !== wanted) {
    out.push(
      finding(
        "package",
        `node_modules/${PKG}`,
        `installed ${own} differs from the pinned ${wanted}; run a frozen install`,
      ),
    );
  }
  const running = ownVersion();
  if (own === undefined && wanted !== running) {
    out.push(
      finding(
        "package",
        "package.json",
        `running ${running} but the repo pins ${wanted}`,
      ),
    );
  }
  return out;
}

export function verifyPackage(repo: Repo, audit: boolean): Finding[] {
  const pkg = repo.readJson("package.json");
  if (pkg === undefined) return [];
  const out = [
    ...checkScripts(repo, pkg),
    ...checkPins(repo, pkg, audit),
    ...checkOverrides(repo, pkg),
  ];
  const deps = allDependencies(pkg);
  for (const name of BANNED_DEPS.filter((dep) => dep in deps)) {
    out.push(
      finding(
        "package",
        "package.json",
        `${name} is replaced by Oxlint/Oxfmt; remove it`,
      ),
    );
  }
  return out;
}

export function pinnedVersion(repo: Repo): string | undefined {
  const pkg = repo.readJson("package.json");
  if (pkg !== undefined) {
    const declared = allDependencies(pkg)[PKG];
    if (declared !== undefined) return specVersion(declared) ?? declared;
  }
  const budget = repo.readJson("lint-budget.json");
  const version = budget?.["lintVersion"];
  return typeof version === "string" ? version : undefined;
}
