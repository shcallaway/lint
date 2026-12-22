import { readFileSync } from "node:fs";

import { isRecord, parseJsonc, type JsonObject } from "../json.js";
import { packagePath } from "../paths.js";
import { finding, type Finding, type Repo } from "../repo.js";

export interface Budget {
  typedTierC: Record<string, number>;
  /** Temporary: allows a non-empty tier C baseline until the repo's burn-down lands. */
  temporaryBaseline: boolean;
  lintVersion: string | undefined;
}

const FILE = "lint-budget.json";
const KNOWN_KEYS = new Set([
  "version",
  "lintVersion",
  "typedTierC",
  "temporaryBaseline",
]);

export function tierCRules(): string[] {
  const parsed: unknown = parseJsonc(
    readFileSync(packagePath("oxlint-typed-c.json"), "utf8"),
  );
  const rules = isRecord(parsed) ? parsed["rules"] : undefined;
  return isRecord(rules)
    ? Object.keys(rules).map((name) => name.replace(/^typescript\//, ""))
    : [];
}

function numberMap(
  value: unknown,
  label: string,
  problems: Finding[],
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(value)) {
    problems.push(
      finding("budget", FILE, `${label} must be an object of rule -> count`),
    );
    return out;
  }
  for (const [key, count] of Object.entries(value)) {
    if (typeof count === "number" && Number.isInteger(count) && count >= 0)
      out[key] = count;
    else
      problems.push(
        finding(
          "budget",
          FILE,
          `${label}.${key} must be a non-negative integer`,
        ),
      );
  }
  return out;
}

export function readBudget(repo: Repo): {
  budget: Budget;
  problems: Finding[];
} {
  const problems: Finding[] = [];
  const empty: Budget = {
    typedTierC: {},
    temporaryBaseline: false,
    lintVersion: undefined,
  };
  const raw: JsonObject | undefined = repo.has(FILE)
    ? repo.readJson(FILE)
    : undefined;
  if (raw === undefined) {
    problems.push(
      finding(
        "budget",
        FILE,
        'missing lint-budget.json (start from {"version":1})',
      ),
    );
    return { budget: empty, problems };
  }
  for (const key of Object.keys(raw).filter((name) => !KNOWN_KEYS.has(name))) {
    problems.push(
      finding(
        "budget",
        FILE,
        key === "suppressions"
          ? '"suppressions" was removed: there are no inline suppressions, so delete the key'
          : `unknown key "${key}"`,
      ),
    );
  }
  if (raw["version"] !== 1)
    problems.push(finding("budget", FILE, "version must be 1"));
  const typedTierC = numberMap(raw["typedTierC"] ?? {}, "typedTierC", problems);
  const known = new Set(tierCRules());
  for (const key of Object.keys(typedTierC).filter(
    (name) => !known.has(name),
  )) {
    problems.push(
      finding("budget", FILE, `typedTierC.${key} is not a tier C rule`),
    );
  }
  const lintVersion =
    typeof raw["lintVersion"] === "string" ? raw["lintVersion"] : undefined;
  const flag = raw["temporaryBaseline"];
  if (flag !== undefined && typeof flag !== "boolean")
    problems.push(
      finding("budget", FILE, "temporaryBaseline must be true or absent"),
    );
  const temporaryBaseline = flag === true;
  const total = Object.values(typedTierC).reduce((a, b) => a + b, 0);
  if (total > 0 && !temporaryBaseline) {
    problems.push(
      finding(
        "budget",
        FILE,
        `typedTierC baselines must be empty (${total} findings recorded): fix the code. Set "temporaryBaseline": true only while a burn-down card for this repo is open`,
      ),
    );
  }
  if (total === 0 && temporaryBaseline) {
    problems.push(
      finding(
        "budget",
        FILE,
        'the tier C baseline is empty: remove "temporaryBaseline"',
      ),
    );
  }
  return {
    budget: { typedTierC, temporaryBaseline, lintVersion },
    problems,
  };
}
