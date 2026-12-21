import { run } from "./exec.js";
import { isRecord, parseJsonc } from "./json.js";
import { ownVersion } from "./paths.js";
import { finding, type Finding, type Repo } from "./repo.js";
import { pinnedVersion } from "./verify/package.js";

const BUDGET = "lint-budget.json";

function flatten(text: string | undefined): Map<string, number> {
  const out = new Map<string, number>();
  if (text === undefined) return out;
  const parsed: unknown = parseJsonc(text);
  if (!isRecord(parsed)) return out;
  for (const group of ["suppressions", "typedTierC"]) {
    const map = parsed[group];
    if (!isRecord(map)) continue;
    for (const [key, value] of Object.entries(map)) {
      if (typeof value === "number") out.set(`${group}.${key}`, value);
    }
  }
  return out;
}

function gitShow(repo: Repo, rev: string): string | undefined {
  const result = run("git", ["show", `${rev}:${BUDGET}`], { cwd: repo.root });
  return result.status === 0 ? result.stdout : undefined;
}

function baselineRevision(repo: Repo, since: string): string | undefined {
  const before = run("git", ["rev-list", "-1", `--before=${since}`, "HEAD"], {
    cwd: repo.root,
  });
  if (before.status === 0 && before.stdout.trim() !== "")
    return before.stdout.trim();
  const all = run("git", ["rev-list", "HEAD"], { cwd: repo.root });
  const revs = all.stdout.trim().split("\n");
  return revs.length > 1 ? revs.at(-1) : undefined;
}

/** Budgets raised since the given date (any count that went up, or a new entry). */
export function raisedBudgets(repo: Repo, since: string): Finding[] {
  const baseline = baselineRevision(repo, since);
  if (baseline === undefined) return [];
  const before = flatten(gitShow(repo, baseline));
  const after = flatten(gitShow(repo, "HEAD"));
  const out: Finding[] = [];
  for (const [key, now] of after) {
    const was = before.get(key) ?? 0;
    if (now > was) {
      out.push(
        finding(
          "audit",
          BUDGET,
          `${key} was raised from ${was} to ${now} since ${since}`,
        ),
      );
    }
  }
  return out;
}

export function oldPin(repo: Repo): Finding[] {
  const pinned = pinnedVersion(repo);
  const latest = ownVersion();
  if (pinned === latest) return [];
  return [
    finding(
      "audit",
      "package.json",
      `pins @shcallaway/lint ${pinned ?? "nothing"} but the latest is ${latest}`,
    ),
  ];
}
