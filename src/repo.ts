import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { isRecord, parseJsonc, type JsonObject } from "./json.js";
import { ignorePatterns } from "./paths.js";

export interface Finding {
  check: string;
  file: string;
  message: string;
}

export function finding(check: string, file: string, message: string): Finding {
  return { check, file, message };
}

function globToRegExp(glob: string): RegExp {
  let source = "";
  let index = 0;
  while (index < glob.length) {
    const rest = glob.slice(index);
    if (rest.startsWith("**/")) {
      source += "(?:.*/)?";
      index += 3;
    } else if (rest.startsWith("/**")) {
      source += "(?:/.*)?";
      index += 3;
    } else if (rest.startsWith("*")) {
      source += "[^/]*";
      index += 1;
    } else {
      source += glob.charAt(index).replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      index += 1;
    }
  }
  return new RegExp(`^${source}$`);
}

function walk(root: string, dir: string, out: string[]): void {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(root, rel, out);
    else out.push(rel);
  }
}

function listFiles(root: string): string[] {
  try {
    const raw = execFileSync(
      "git",
      ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
    );
    return raw.split("\0").filter((name) => name !== "");
  } catch {
    const out: string[] = [];
    walk(root, "", out);
    return out;
  }
}

export interface Repo {
  root: string;
  /** Files the checks care about: tracked or untracked-not-ignored, minus the package ignore list. */
  files: string[];
  /** True when this repo is the lint package itself (dogfood). */
  isSelf: boolean;
  has(rel: string): boolean;
  read(rel: string): string;
  readJson(rel: string): JsonObject | undefined;
  match(pattern: RegExp): string[];
}

export function openRepo(root: string): Repo {
  const ignored = ignorePatterns().map(globToRegExp);
  const files = listFiles(root).filter(
    (rel) => existsSync(join(root, rel)) && !ignored.some((re) => re.test(rel)),
  );
  const readJson = (rel: string): JsonObject | undefined => {
    if (!existsSync(join(root, rel))) return undefined;
    const parsed: unknown = parseJsonc(readFileSync(join(root, rel), "utf8"));
    return isRecord(parsed) ? parsed : undefined;
  };
  const self = existsSync(join(root, "package.json"))
    ? readJson("package.json")?.["name"] === "@shcallaway/lint"
    : false;
  return {
    root,
    files,
    isSelf: self,
    has: (rel) => existsSync(join(root, rel)),
    read: (rel) => readFileSync(join(root, rel), "utf8"),
    readJson,
    match: (pattern) => files.filter((rel) => pattern.test(rel)),
  };
}

export const SOURCE_RE = /\.[cm]?[jt]sx?$/;
export const PYTHON_RE = /\.py$/;

export function isPythonRepo(repo: Repo): boolean {
  return (
    (!repo.isSelf && repo.has("ruff.toml")) || repo.match(PYTHON_RE).length > 0
  );
}

/** True when the repo has Python source of its own (ignored dirs such as node_modules excluded). */
export function hasPythonSource(repo: Repo): boolean {
  return repo.match(PYTHON_RE).length > 0;
}

export function isNodeRepo(repo: Repo): boolean {
  return repo.has("package.json");
}
