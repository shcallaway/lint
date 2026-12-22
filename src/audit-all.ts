import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { oldPin, raisedBudgets, workflowPin } from "./audit.js";
import { run } from "./exec.js";
import { openRepo, PYTHON_RE, type Finding } from "./repo.js";
import { readBudget } from "./verify/budget.js";
import { verify } from "./verify/index.js";

export interface AuditAllOptions {
  owner: string;
  only: string;
  since: string;
  requireAdoption: boolean;
}

/** Repos that are not code the audit should look at. */
const SKIP_REPOS = new Set(["hermes-state"]);

function gh(args: string[], cwd: string): string {
  const result = run("gh", args, { cwd });
  if (result.status !== 0) {
    throw new Error(`gh ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

function listRepos(options: AuditAllOptions, cwd: string): string[] {
  const raw = gh(
    [
      "repo",
      "list",
      options.owner,
      "--no-archived",
      "--source",
      "--limit",
      "500",
      "--json",
      "name",
      "--jq",
      ".[].name",
    ],
    cwd,
  );
  return raw
    .split("\n")
    .filter((name) => name !== "")
    .filter((name) => !name.startsWith("archive-") && !SKIP_REPOS.has(name))
    .filter((name) => options.only === "" || name === options.only)
    .toSorted();
}

function tagResolver(
  owner: string,
  cwd: string,
): (version: string) => string | undefined {
  const cache = new Map<string, string | undefined>();
  return (version) => {
    if (!cache.has(version)) {
      const result = run(
        "gh",
        ["api", `repos/${owner}/lint/commits/v${version}`, "--jq", ".sha"],
        { cwd },
      );
      const sha = result.stdout.trim();
      cache.set(version, result.status === 0 && sha !== "" ? sha : undefined);
    }
    return cache.get(version);
  };
}

function isCodeRepo(root: string): boolean {
  if (existsSync(join(root, "package.json"))) return true;
  if (existsSync(join(root, "ruff.toml"))) return true;
  const tracked = run("git", ["ls-files"], { cwd: root }).stdout.split("\n");
  return tracked.some((file) => PYTHON_RE.test(file));
}

function budgetDeleted(root: string): boolean {
  const log = run(
    "git",
    ["log", "-1", "--format=%H", "--diff-filter=D", "--", "lint-budget.json"],
    { cwd: root },
  );
  return log.stdout.trim() !== "";
}

interface Result {
  name: string;
  findings: Finding[];
  warning: string | undefined;
}

function auditOne(
  options: AuditAllOptions,
  name: string,
  work: string,
  tagSha: (version: string) => string | undefined,
): Result {
  const dir = join(work, name);
  gh(
    [
      "repo",
      "clone",
      `${options.owner}/${name}`,
      dir,
      "--",
      "--depth",
      "100",
      "--quiet",
    ],
    work,
  );
  if (readdirSync(dir).filter((entry) => entry !== ".git").length === 0) {
    return { name, findings: [], warning: undefined };
  }
  if (!isCodeRepo(dir)) return { name, findings: [], warning: undefined };
  if (!existsSync(join(dir, "lint-budget.json"))) {
    if (options.requireAdoption || budgetDeleted(dir)) {
      return {
        name,
        findings: [
          {
            check: "audit",
            file: "lint-budget.json",
            message:
              "no lint-budget.json (adoption is required or the file was deleted)",
          },
        ],
        warning: undefined,
      };
    }
    return {
      name,
      findings: [],
      warning: "has not adopted @shcallaway/lint yet",
    };
  }
  const repo = openRepo(dir);
  const findings = [
    ...verify(repo, { audit: true }).findings,
    ...oldPin(repo),
    ...raisedBudgets(repo, options.since),
    ...workflowPin(repo, tagSha),
  ];
  const baseline = readBudget(repo).budget;
  const warning = baseline.temporaryBaseline
    ? `has a temporary tier C baseline (${Object.values(baseline.typedTierC).reduce((a, b) => a + b, 0)} findings) that must burn down to zero`
    : undefined;
  return { name, findings, warning };
}

function report(owner: string, result: Result): boolean {
  if (result.warning !== undefined) {
    process.stderr.write(`warning: ${result.name} ${result.warning}\n`);
  }
  if (result.findings.length === 0) return false;
  process.stdout.write(`${owner}/${result.name}\n`);
  for (const item of result.findings) {
    process.stdout.write(`  ${item.file}: [${item.check}] ${item.message}\n`);
  }
  return true;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Audits every non-archived, non-fork repo of the owner from this machine,
 * using the local `gh` login. Checks drift only (verify, old pin, raised
 * budget, workflow pin); each repo's own CI runs the full `check`.
 * Returns 0 when clean, 1 when a repo drifted, 2 when the audit itself broke.
 */
export function auditAll(options: AuditAllOptions): number {
  const work = mkdtempSync(join(tmpdir(), "shcallaway-audit-"));
  try {
    const tagSha = tagResolver(options.owner, work);
    let drifted = 0;
    const broken: string[] = [];
    const names = listRepos(options, work);
    for (const name of names) {
      try {
        if (report(options.owner, auditOne(options, name, work, tagSha))) {
          drifted += 1;
        }
      } catch (error) {
        broken.push(`${name}: ${describe(error)}`);
      } finally {
        rmSync(join(work, name), { recursive: true, force: true });
      }
    }
    for (const line of broken) process.stderr.write(`audit broke: ${line}\n`);
    process.stderr.write(
      `audit: ${names.length} repos, ${drifted} drifted, ${broken.length} could not be audited\n`,
    );
    if (broken.length > 0) return 2;
    return drifted > 0 ? 1 : 0;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
