import { readFileSync } from "node:fs";
import { dirname, posix } from "node:path";

import {
  asStringArray,
  isRecord,
  parseJsonc,
  type JsonObject,
} from "../json.js";
import { packagePath } from "../paths.js";
import { finding, isNodeRepo, type Finding, type Repo } from "../repo.js";

const TSCONFIG_RE = /(?:^|\/)tsconfig(?:\.[\w.-]+)?\.json$/;
const SHARED_EXTENDS_RE =
  /(?:^|\/)@shcallaway\/lint\/tsconfig\/(?:node|bun|web)\.json$/;
const SELF_BASE_RE = /(?:^|\/)tsconfig\/(?:node|bun|web|base)\.json$/;
const LOOSE_KEYS = new Set(["skipLibCheck", "resolveJsonModule"]);

export function tsconfigFiles(repo: Repo): string[] {
  return repo
    .match(TSCONFIG_RE)
    .filter((rel) => !(repo.isSelf && rel.startsWith("tsconfig/")));
}

function baseOptions(): JsonObject {
  const parsed: unknown = parseJsonc(
    readFileSync(packagePath("tsconfig", "base.json"), "utf8"),
  );
  const options = isRecord(parsed) ? parsed["compilerOptions"] : undefined;
  return isRecord(options) ? options : {};
}

function resolveLocal(from: string, spec: string): string {
  const joined = posix.normalize(posix.join(dirname(from), spec));
  return joined.endsWith(".json") ? joined : `${joined}.json`;
}

interface Chain {
  reachesBase: boolean;
  options: JsonObject;
  problems: string[];
}

function mergeChain(repo: Repo, rel: string, seen: Set<string>): Chain {
  const chain: Chain = { reachesBase: false, options: {}, problems: [] };
  if (seen.has(rel)) return chain;
  seen.add(rel);
  const config = repo.readJson(rel);
  if (config === undefined) {
    chain.problems.push(`cannot read ${rel}`);
    return chain;
  }
  const rawExtends = config["extends"];
  const specs =
    typeof rawExtends === "string" ? [rawExtends] : asStringArray(rawExtends);
  for (const spec of specs) {
    if (
      SHARED_EXTENDS_RE.test(spec) ||
      (repo.isSelf && SELF_BASE_RE.test(spec))
    ) {
      chain.reachesBase = true;
      Object.assign(chain.options, baseOptions());
    } else if (spec.startsWith(".")) {
      const parent = mergeChain(repo, resolveLocal(rel, spec), seen);
      chain.reachesBase = chain.reachesBase || parent.reachesBase;
      Object.assign(chain.options, parent.options);
      chain.problems.push(...parent.problems);
    }
  }
  const own = config["compilerOptions"];
  if (isRecord(own)) Object.assign(chain.options, own);
  return chain;
}

function weakenedKeys(effective: JsonObject): string[] {
  const base = baseOptions();
  const weak: string[] = [];
  for (const [key, wanted] of Object.entries(base)) {
    if (LOOSE_KEYS.has(key)) continue;
    const isFlag = typeof wanted === "boolean";
    if ((isFlag || key === "moduleDetection") && effective[key] !== wanted)
      weak.push(key);
  }
  return weak;
}

export function verifyTsconfigs(repo: Repo): Finding[] {
  const out: Finding[] = [];
  const files = tsconfigFiles(repo);
  if (
    isNodeRepo(repo) &&
    files.length === 0 &&
    repo.match(/\.[cm]?tsx?$/).length > 0
  ) {
    out.push(
      finding(
        "tsconfig",
        "tsconfig.json",
        "TypeScript sources without a tsconfig.json extending the shared base",
      ),
    );
  }
  for (const rel of files) {
    const chain = mergeChain(repo, rel, new Set());
    if (!chain.reachesBase) {
      out.push(
        finding(
          "tsconfig",
          rel,
          'must extend "@shcallaway/lint/tsconfig/{node,bun,web}.json" (directly or through a local tsconfig)',
        ),
      );
      continue;
    }
    for (const key of weakenedKeys(chain.options)) {
      out.push(
        finding(
          "tsconfig",
          rel,
          `compilerOptions.${key} is weaker than the shared base`,
        ),
      );
    }
    out.push(
      ...chain.problems.map((problem) => finding("tsconfig", rel, problem)),
    );
  }
  return out;
}
