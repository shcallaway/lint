import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../exec.js";
import { isRecord, parseJsonc, type JsonObject } from "../json.js";
import {
  ignorePatterns,
  packagePath,
  resolveBin,
  resolveTsgolint,
} from "../paths.js";
import type { Repo } from "../repo.js";
import { readBudget, tierCRules } from "../verify/budget.js";
import { begin, report, type StepOutcome } from "./steps.js";

export function ignoreArgs(): string[] {
  return ignorePatterns().flatMap((pattern) => ["--ignore-pattern", pattern]);
}

function rulesOf(file: string): JsonObject {
  const parsed: unknown = parseJsonc(readFileSync(packagePath(file), "utf8"));
  const rules = isRecord(parsed) ? parsed["rules"] : undefined;
  return isRecord(rules) ? rules : {};
}

function mergedTypedConfig(dir: string): string {
  const path = join(dir, "oxlint-typed-all.json");
  const config = {
    plugins: ["typescript"],
    categories: {},
    rules: {
      ...rulesOf("oxlint-typed.json"),
      ...rulesOf("oxlint-typed-c.json"),
    },
  };
  writeFileSync(path, JSON.stringify(config));
  return path;
}

interface Diagnostic {
  rule: string;
  where: string;
  message: string;
}

interface TypedResult {
  files: number;
  diagnostics: Diagnostic[];
  error: string | undefined;
}

function toDiagnostic(raw: unknown): Diagnostic | undefined {
  if (!isRecord(raw)) return undefined;
  const code = typeof raw["code"] === "string" ? raw["code"] : "";
  const labels = raw["labels"];
  const first: unknown = Array.isArray(labels) ? labels[0] : undefined;
  const span = isRecord(first) ? first["span"] : undefined;
  const line = isRecord(span) ? String(span["line"]) : "?";
  const file = typeof raw["filename"] === "string" ? raw["filename"] : "?";
  const message = typeof raw["message"] === "string" ? raw["message"] : "";
  return {
    rule: code.replace(/^typescript\((.*)\)$/, "$1"),
    where: `${file}:${line}`,
    message,
  };
}

function runTyped(repo: Repo): TypedResult {
  const dir = mkdtempSync(join(tmpdir(), "shcallaway-lint-"));
  try {
    const tsgolint = resolveTsgolint();
    const env: Record<string, string> =
      tsgolint === undefined ? {} : { OXLINT_TSGOLINT_PATH: tsgolint };
    const args = [
      "--type-aware",
      "-c",
      mergedTypedConfig(dir),
      "--disable-nested-config",
      "-f",
      "json",
      ...ignoreArgs(),
      ".",
    ];
    const result = run(
      process.execPath,
      [resolveBin("oxlint", "oxlint"), ...args],
      { cwd: repo.root, env },
    );
    const parsed: unknown = parseOutput(result.stdout);
    if (!isRecord(parsed)) {
      return {
        files: 0,
        diagnostics: [],
        error: `typed oxlint produced no JSON (exit ${result.status}): ${result.stderr || result.stdout}`,
      };
    }
    const raw = parsed["diagnostics"];
    const diagnostics = (Array.isArray(raw) ? raw : [])
      .map(toDiagnostic)
      .filter((d): d is Diagnostic => d !== undefined);
    const files =
      typeof parsed["number_of_files"] === "number"
        ? parsed["number_of_files"]
        : 0;
    return { files, diagnostics, error: undefined };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function parseOutput(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Typed rules: tier A+B block; tier C is compared with the baselines in lint-budget.json. */
export function typedSteps(repo: Repo, syntaxFiles: number): StepOutcome[] {
  begin("typed oxlint (tier A+B blocking, tier C against baselines)");
  const typed = runTyped(repo);
  if (typed.error !== undefined) {
    process.stdout.write(`${typed.error}\n`);
    return [report("typed oxlint", false)];
  }
  const tierC = new Set(tierCRules());
  const blocking = typed.diagnostics.filter((d) => !tierC.has(d.rule));
  for (const d of blocking)
    process.stdout.write(`${d.where}: ${d.rule}: ${d.message}\n`);
  const outcomes = [report("typed oxlint tier A+B", blocking.length === 0)];
  const guardOk = typed.files >= syntaxFiles;
  if (!guardOk) {
    process.stdout.write(
      `typed pass examined ${typed.files} files but the syntax pass examined ${syntaxFiles}: some files are outside every tsconfig, so their typed rules never ran\n`,
    );
  }
  outcomes.push(report("typed pass covers every linted file", guardOk));
  outcomes.push(tierCStep(repo, typed));
  return outcomes;
}

function tierCStep(repo: Repo, typed: TypedResult): StepOutcome {
  begin("tier C baselines");
  const { budget } = readBudget(repo);
  const counts = new Map<string, number>();
  for (const d of typed.diagnostics)
    counts.set(d.rule, (counts.get(d.rule) ?? 0) + 1);
  let ok = true;
  for (const rule of tierCRules()) {
    const actual = counts.get(rule) ?? 0;
    const baseline = budget.typedTierC[rule] ?? 0;
    if (actual !== baseline) {
      ok = false;
      const hint =
        actual > baseline
          ? "fix the new findings"
          : `lower the baseline to ${actual}`;
      process.stdout.write(
        `${rule}: ${actual} findings, baseline ${baseline}: ${hint}\n`,
      );
      if (actual > baseline) printWhere(typed, rule);
    }
  }
  return report("tier C baselines", ok);
}

const MAX_LISTED = 20;

function printWhere(typed: TypedResult, rule: string): void {
  const hits = typed.diagnostics.filter((d) => d.rule === rule);
  for (const d of hits.slice(0, MAX_LISTED))
    process.stdout.write(`  ${d.where}\n`);
  if (hits.length > MAX_LISTED)
    process.stdout.write(`  ... ${hits.length - MAX_LISTED} more\n`);
}
