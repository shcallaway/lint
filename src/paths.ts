import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { asStringArray, isRecord, parseJsonc } from "./json.js";

export const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromPackage = createRequire(join(packageRoot, "package.json"));

export function packagePath(...parts: string[]): string {
  return join(packageRoot, ...parts);
}

export function readPackageJson(): Record<string, unknown> {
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
  const manifestPath = requireFromPackage.resolve(`${dependency}/package.json`);
  const manifest: unknown = parseJsonc(readFileSync(manifestPath, "utf8"));
  const field = isRecord(manifest) ? manifest["bin"] : undefined;
  return join(dirname(manifestPath), binEntry(field, bin));
}

function binEntry(field: unknown, bin: string): string {
  if (typeof field === "string") return field;
  const named = isRecord(field) ? field[bin] : undefined;
  return typeof named === "string" ? named : bin;
}

/** The native tsgolint binary for this platform, from the pinned oxlint-tsgolint. */
export function resolveTsgolint(): string | undefined {
  const platform = process.platform === "win32" ? "win32" : process.platform;
  const file = process.platform === "win32" ? "tsgolint.exe" : "tsgolint";
  try {
    return requireFromPackage.resolve(
      `@oxlint-tsgolint/${platform}-${process.arch}/${file}`,
    );
  } catch {
    return undefined;
  }
}

export function ignorePatterns(): string[] {
  const parsed: unknown = parseJsonc(
    readFileSync(packagePath("oxlint.json"), "utf8"),
  );
  return isRecord(parsed) ? asStringArray(parsed["ignorePatterns"]) : [];
}
