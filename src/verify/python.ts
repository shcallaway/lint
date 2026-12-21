import { asStringArray, isRecord, type JsonObject } from "../json.js";
import { packagePath } from "../paths.js";
import { finding, isPythonRepo, type Finding, type Repo } from "../repo.js";
import { sha256 } from "./configs.js";

const ALLOWED_PYRIGHT_KEYS = new Set([
  "include",
  "extraPaths",
  "stubPath",
  "pythonVersion",
  "pythonPlatform",
  "venvPath",
  "venv",
  "executionEnvironments",
]);

const PYRIGHT_FILE = "pyrightconfig.json";

export function pyrightOverrides(repo: Repo): JsonObject {
  const config = repo.readJson(PYRIGHT_FILE) ?? {};
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(config)) {
    if (ALLOWED_PYRIGHT_KEYS.has(key)) out[key] = value;
  }
  return out;
}

function checkPyright(repo: Repo): Finding[] {
  const config = repo.readJson(PYRIGHT_FILE);
  if (config === undefined) return [];
  const out: Finding[] = [];
  for (const [key, value] of Object.entries(config)) {
    if (ALLOWED_PYRIGHT_KEYS.has(key)) continue;
    const strictMode =
      key === "typeCheckingMode" &&
      (value === "standard" || value === "strict");
    const strictRule =
      key.startsWith("report") && (value === "error" || value === true);
    if (!strictMode && !strictRule) {
      out.push(
        finding(
          "python",
          PYRIGHT_FILE,
          `"${key}" is not allowed: only ${[...ALLOWED_PYRIGHT_KEYS].join(", ")} may be set locally (rules cannot be weakened)`,
        ),
      );
    }
  }
  const paths = asStringArray(config["extraPaths"]);
  if (paths.some((path) => path.startsWith("/"))) {
    out.push(finding("python", PYRIGHT_FILE, "extraPaths must be relative"));
  }
  const envs = config["executionEnvironments"];
  if (
    Array.isArray(envs) &&
    envs.some(
      (env) =>
        isRecord(env) &&
        Object.keys(env).some((key) => key.startsWith("report")),
    )
  ) {
    out.push(
      finding(
        "python",
        PYRIGHT_FILE,
        "executionEnvironments must not override rules",
      ),
    );
  }
  return out;
}

export function verifyPython(repo: Repo): Finding[] {
  if (!isPythonRepo(repo)) return [];
  const out: Finding[] = [];
  if (!repo.has("ruff.toml")) {
    out.push(
      finding(
        "python",
        "ruff.toml",
        "missing: copy ruff.toml from the shared package",
      ),
    );
  } else if (
    sha256(`${repo.root}/ruff.toml`) !== sha256(packagePath("ruff.toml"))
  ) {
    out.push(
      finding(
        "python",
        "ruff.toml",
        "differs from the shared package ruff.toml (compared by hash); copy it unchanged",
      ),
    );
  }
  for (const rel of repo.match(/(?:^|\/)\.ruff\.toml$/)) {
    out.push(finding("python", rel, "local ruff config is not allowed"));
  }
  const configFiles = repo.match(
    /(?:^|\/)(?:pyproject\.toml|setup\.cfg|tox\.ini)$/,
  );
  for (const rel of configFiles) {
    if (
      /\[(?:tool\.(?:ruff|pyright|basedpyright|mypy|flake8|black|isort)|flake8|mypy)/.test(
        repo.read(rel),
      )
    ) {
      out.push(
        finding(
          "python",
          rel,
          "lint/type tool config must come from the shared package, not this file",
        ),
      );
    }
  }
  return [...out, ...checkPyright(repo)];
}
