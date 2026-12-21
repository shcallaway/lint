import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { asStringArray, isRecord, parseJsonc } from "./json.js";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Finds an installed dependency by walking up node_modules from this package (handles hoisting). */
function findPackageDir(name: string): string | undefined {
  let dir = packageRoot;
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export function packagePath(...parts: string[]): string {
  return join(packageRoot, ...parts);
}

function readPackageJson(): Record<string, unknown> {
  const parsed: unknown = parseJsonc(
    readFileSync(packagePath("package.json"), "utf8"),
  );
  return isRecord(parsed) ? parsed : {};
}

export function ownVersion(): string {
  const version = readPackageJson()["version"];
  return typeof version === "string" ? version : "0.0.0";
}

/** The exact tool versions this package pins, from its own dependencies. */
export function pinnedTools(): Record<string, string> {
  const deps = readPackageJson()["dependencies"];
  const out: Record<string, string> = {};
  if (!isRecord(deps)) return out;
  for (const [name, version] of Object.entries(deps)) {
    if (typeof version === "string") out[name] = version;
  }
  return out;
}

/** Absolute path of a bin script from a dependency of this package. */
export function resolveBin(dependency: string, bin: string): string {
  const dir = findPackageDir(dependency);
  if (dir === undefined) throw new Error(`${dependency} is not installed`);
  const manifest: unknown = parseJsonc(
    readFileSync(join(dir, "package.json"), "utf8"),
  );
  const field = isRecord(manifest) ? manifest["bin"] : undefined;
  return join(dir, binEntry(field, bin));
}

function binEntry(field: unknown, bin: string): string {
  if (typeof field === "string") return field;
  const named = isRecord(field) ? field[bin] : undefined;
  return typeof named === "string" ? named : bin;
}

/** The version of a dependency as this package resolves it (not the repo's own copy). */
export function resolvedVersion(dependency: string): string | undefined {
  const dir = findPackageDir(dependency);
  if (dir === undefined) return undefined;
  const manifest: unknown = parseJsonc(
    readFileSync(join(dir, "package.json"), "utf8"),
  );
  const version = isRecord(manifest) ? manifest["version"] : undefined;
  return typeof version === "string" ? version : undefined;
}

/** The native tsgolint binary for this platform, from the pinned oxlint-tsgolint. */
export function resolveTsgolint(): string | undefined {
  const platform = process.platform === "win32" ? "win32" : process.platform;
  const file = process.platform === "win32" ? "tsgolint.exe" : "tsgolint";
  const dir = findPackageDir(`@oxlint-tsgolint/${platform}-${process.arch}`);
  return dir === undefined ? undefined : join(dir, file);
}

export function ignorePatterns(): string[] {
  const parsed: unknown = parseJsonc(
    readFileSync(packagePath("oxlint.json"), "utf8"),
  );
  return isRecord(parsed) ? asStringArray(parsed["ignorePatterns"]) : [];
}
