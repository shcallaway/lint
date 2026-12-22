import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import { run } from "../exec.js";
import { isRecord, parseJsonc } from "../json.js";
import { ignorePatterns, packagePath } from "../paths.js";
import { PYTHON_RE, type Repo } from "../repo.js";
import { pyrightOverrides } from "../verify/python.js";
import { plainStep, type StepOutcome } from "./steps.js";

const PATH_KEYS = ["include", "exclude", "extraPaths", "stubPath", "venvPath"];

/** Always excluded from basedpyright, on top of the shared oxlint ignore list. */
const PYRIGHT_EXCLUDES = [
  "**/node_modules",
  "**/.venv",
  "**/venv",
  "**/__pycache__",
  "**/.git",
  "**/dist",
  "**/build",
];

/** The oxlint ignore list in pyright glob form (`dir/**` becomes `dir`). */
function pyrightExcludes(): string[] {
  const shared = ignorePatterns().map((pattern) =>
    pattern.replace(/\/\*\*$/, ""),
  );
  return [...new Set([...PYRIGHT_EXCLUDES, ...shared])];
}

/** The merged config lives in a tmp dir, so relative paths must point at the repo. */
function rebase(root: string, value: unknown): unknown {
  if (typeof value === "string") {
    return isAbsolute(value) ? value : resolve(root, value);
  }
  return Array.isArray(value) ? value.map((v) => rebase(root, v)) : value;
}

function rebasePaths(root: string, config: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...config };
  for (const key of PATH_KEYS) {
    if (key in out) out[key] = rebase(root, out[key]);
  }
  const envs = out["executionEnvironments"];
  if (Array.isArray(envs)) {
    out["executionEnvironments"] = envs.map((env: unknown) =>
      isRecord(env)
        ? {
            ...env,
            root: rebase(root, env["root"] ?? "."),
            ...("extraPaths" in env
              ? { extraPaths: rebase(root, env["extraPaths"]) }
              : {}),
          }
        : env,
    );
  }
  return out;
}

function pyrightConfig(repo: Repo, dir: string, scripts: string[]): string {
  const template: unknown = parseJsonc(
    readFileSync(packagePath("pyrightconfig.json"), "utf8"),
  );
  const merged = rebasePaths(repo.root, {
    ...(isRecord(template) ? template : {}),
    exclude: pyrightExcludes(),
    ...pyrightOverrides(repo),
  });
  if (scripts.length > 0) {
    const include = merged["include"];
    merged["include"] = [
      ...(Array.isArray(include) ? include.map(String) : []),
      ...scripts.map((rel) => resolve(repo.root, rel)),
    ];
  }
  const path = join(dir, "pyrightconfig.json");
  writeFileSync(path, JSON.stringify(merged));
  return path;
}

/** Extensionless python-shebang scripts: ruff and basedpyright only find `*.py` on their own. */
function scriptFiles(repo: Repo): string[] {
  return repo.pythonFiles.filter((rel) => !PYTHON_RE.test(rel));
}

export function checkPython(repo: Repo): StepOutcome[] {
  const config = packagePath("ruff.toml");
  const scripts = scriptFiles(repo);
  const outcomes = [
    plainStep("ruff check", () =>
      run(
        "ruff",
        ["check", "--config", config, "--no-cache", ".", ...scripts],
        {
          cwd: repo.root,
        },
      ),
    ),
    plainStep("ruff format --check", () =>
      run(
        "ruff",
        [
          "format",
          "--check",
          "--config",
          config,
          "--no-cache",
          ".",
          ...scripts,
        ],
        { cwd: repo.root },
      ),
    ),
  ];
  const dir = mkdtempSync(join(tmpdir(), "shcallaway-lint-py-"));
  try {
    const project = pyrightConfig(repo, dir, scripts);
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
  const scripts = scriptFiles(repo);
  const fix = run(
    "ruff",
    ["check", "--fix", "--config", config, "--no-cache", ".", ...scripts],
    { cwd: repo.root },
  );
  const format = run(
    "ruff",
    ["format", "--config", config, "--no-cache", ".", ...scripts],
    { cwd: repo.root },
  );
  process.stdout.write(fix.stdout + format.stdout);
  return Math.max(fix.status, format.status);
}
