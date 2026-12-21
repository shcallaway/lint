import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../exec.js";
import { isRecord, parseJsonc } from "../json.js";
import { packagePath } from "../paths.js";
import type { Repo } from "../repo.js";
import { pyrightOverrides } from "../verify/python.js";
import { plainStep, type StepOutcome } from "./steps.js";

function pyrightConfig(repo: Repo, dir: string): string {
  const template: unknown = parseJsonc(
    readFileSync(packagePath("pyrightconfig.json"), "utf8"),
  );
  const merged = {
    ...(isRecord(template) ? template : {}),
    ...pyrightOverrides(repo),
  };
  const path = join(dir, "pyrightconfig.json");
  writeFileSync(path, JSON.stringify(merged));
  return path;
}

export function checkPython(repo: Repo): StepOutcome[] {
  const config = packagePath("ruff.toml");
  const outcomes = [
    plainStep("ruff check", () =>
      run("ruff", ["check", "--config", config, "--no-cache", "."], {
        cwd: repo.root,
      }),
    ),
    plainStep("ruff format --check", () =>
      run(
        "ruff",
        ["format", "--check", "--config", config, "--no-cache", "."],
        { cwd: repo.root },
      ),
    ),
  ];
  const dir = mkdtempSync(join(tmpdir(), "shcallaway-lint-py-"));
  try {
    const project = pyrightConfig(repo, dir);
    outcomes.push(
      plainStep("basedpyright", () =>
        run("basedpyright", ["-p", project], { cwd: repo.root }),
      ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return outcomes;
}

export function fixPython(repo: Repo): number {
  const config = packagePath("ruff.toml");
  const fix = run(
    "ruff",
    ["check", "--fix", "--config", config, "--no-cache", "."],
    { cwd: repo.root },
  );
  const format = run(
    "ruff",
    ["format", "--config", config, "--no-cache", "."],
    { cwd: repo.root },
  );
  process.stdout.write(fix.stdout + format.stdout);
  return Math.max(fix.status, format.status);
}
