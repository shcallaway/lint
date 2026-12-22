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
  if (parsed["temporaryBaseline"] === true) out.set("temporaryBaseline", 1);
  for (const group of ["typedTierC"]) {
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
  const baselineText = gitShow(repo, baseline);
  // No budget file at the baseline: the repo adopted the package inside the
  // window, so its first baseline is adoption, not a raise. (A budget file
  // deleted later is red in its own check.)
  if (baselineText === undefined) return [];
  const before = flatten(baselineText);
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
  if (repo.isSelf) return [];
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

const WORKFLOW_DIR_RE = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const CHECKS_USES_RE =
  /uses:\s*shcallaway\/lint\/\.github\/workflows\/checks\.yml@(\S+)(?:[ \t]+#[ \t]*v?(\S+))?/g;
const FULL_SHA_RE = /^[0-9a-f]{40}$/;

/**
 * The repo's CI must still call the shared checks workflow, pinned to a full
 * commit SHA whose version comment matches the package pin (and, when the tag
 * can be resolved, the SHA that tag points at).
 */
export function workflowPin(
  repo: Repo,
  tagSha: (version: string) => string | undefined,
): Finding[] {
  if (repo.isSelf) return [];
  const calls: { file: string; ref: string; version: string | undefined }[] =
    [];
  for (const file of repo.match(WORKFLOW_DIR_RE)) {
    for (const match of repo.read(file).matchAll(CHECKS_USES_RE)) {
      calls.push({ file, ref: match[1] ?? "", version: match[2] });
    }
  }
  if (calls.length === 0) {
    return [
      finding(
        "audit",
        ".github/workflows",
        "no workflow calls shcallaway/lint checks.yml (the build gate was removed)",
      ),
    ];
  }
  const pinned = pinnedVersion(repo);
  const out: Finding[] = [];
  for (const call of calls) {
    if (!FULL_SHA_RE.test(call.ref)) {
      out.push(
        finding(
          "audit",
          call.file,
          `checks.yml must be pinned to a full commit SHA, not ${call.ref}`,
        ),
      );
    } else if (call.version === undefined) {
      out.push(
        finding(
          "audit",
          call.file,
          "checks.yml pin has no # vX.Y.Z version comment",
        ),
      );
    } else {
      if (pinned !== undefined && call.version !== pinned) {
        out.push(
          finding(
            "audit",
            call.file,
            `checks.yml is pinned at v${call.version} but the package pins ${pinned}`,
          ),
        );
      }
      const expected = tagSha(call.version);
      if (expected !== undefined && expected !== call.ref) {
        out.push(
          finding(
            "audit",
            call.file,
            `checks.yml SHA ${call.ref} is not the commit of tag v${call.version} (${expected})`,
          ),
        );
      }
    }
  }
  return out;
}
