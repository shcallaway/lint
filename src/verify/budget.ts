import { readFileSync } from "node:fs";

import { isRecord, parseJsonc, type JsonObject } from "../json.js";
import { packagePath } from "../paths.js";
import { finding, type Finding, type Repo } from "../repo.js";
import type { Counts } from "./suppressions.js";

export interface Budget {
  suppressions: Record<string, number>;
  typedTierC: Record<string, number>;
  lintVersion: string | undefined;
}

const FILE = "lint-budget.json";
const KNOWN_KEYS = new Set([
  "version",
  "lintVersion",
  "suppressions",
  "typedTierC",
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
    suppressions: {},
    typedTierC: {},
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
        'missing lint-budget.json (start from {"version":1,"suppressions":{},"typedTierC":{}})',
      ),
    );
    return { budget: empty, problems };
  }
  for (const key of Object.keys(raw).filter((name) => !KNOWN_KEYS.has(name))) {
    problems.push(finding("budget", FILE, `unknown key "${key}"`));
  }
  if (raw["version"] !== 1)
    problems.push(finding("budget", FILE, "version must be 1"));
  const suppressions = numberMap(
    raw["suppressions"] ?? {},
    "suppressions",
    problems,
  );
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
  return { budget: { suppressions, typedTierC, lintVersion }, problems };
}

export function compareBudget(budget: Budget, counts: Counts): Finding[] {
  const out: Finding[] = [];
  const keys = new Set([...Object.keys(budget.suppressions), ...counts.keys()]);
  for (const key of [...keys].toSorted()) {
    const allowed = budget.suppressions[key] ?? 0;
    const actual = counts.get(key) ?? 0;
    if (actual > allowed) {
      out.push(
        finding(
          "budget",
          FILE,
          `${key}: ${actual} suppressions but the budget is ${allowed}; fix the code, do not raise the budget`,
        ),
      );
    } else if (actual < allowed) {
      out.push(
        finding(
          "budget",
          FILE,
          `${key}: only ${actual} suppressions left but the budget is ${allowed}; lower it to ${actual}`,
        ),
      );
    }
  }
  return out;
}
