import { isRecord } from "../json.js";
import { finding, SOURCE_RE, type Finding, type Repo } from "../repo.js";
import { allDependencies } from "./package.js";

const TEST_FILE_RES = [
  /\.(?:test|spec)\.[cm]?[jt]sx?$/,
  /(?:^|\/)__tests__\//,
  /(?:^|\/)test_[^/]*\.py$/,
  /_test\.py$/,
  /(?:^|\/)conftest\.py$/,
  /_test\.go$/,
  /(?:^|\/)(?:vitest|jest|playwright|cypress)\.config\.[cm]?[jt]s$/,
  /(?:^|\/)(?:pytest\.ini|tox\.ini)$/,
];
const RUNNER_IMPORT_RE =
  /(?:from|import|require\()\s*\(?\s*["'](?:vitest|bun:test|node:test|jest|@jest\/globals|mocha|@playwright\/test|cypress|ava|uvu)["']/;
const RUNNER_DEPS = new Set([
  "jest",
  "vitest",
  "mocha",
  "ava",
  "jasmine",
  "karma",
  "cypress",
  "uvu",
  "tap",
  "ts-jest",
  "babel-jest",
  "@playwright/test",
  "@types/jest",
  "@types/mocha",
  "@jest/globals",
]);
const RUNNER_DEP_PREFIXES = ["@vitest/", "@testing-library/"];
const RUNNER_SCRIPT_RE =
  /\b(?:vitest|jest|mocha|bun test|node --test|playwright test|pytest)\b/;
const PY_RUNNER_RE = /^\s*(?:pytest|nose2?|tox)\b/im;

function checkDeps(repo: Repo): Finding[] {
  const pkg = repo.readJson("package.json");
  if (pkg === undefined) return [];
  const out: Finding[] = [];
  for (const name of Object.keys(allDependencies(pkg))) {
    if (
      RUNNER_DEPS.has(name) ||
      RUNNER_DEP_PREFIXES.some((prefix) => name.startsWith(prefix))
    ) {
      out.push(
        finding(
          "no-unit-tests",
          "package.json",
          `test dependency ${name}: this repo has no unit tests`,
        ),
      );
    }
  }
  const scripts = pkg["scripts"];
  if (!isRecord(scripts)) return out;
  for (const [name, command] of Object.entries(scripts)) {
    const text = typeof command === "string" ? command : "";
    if (/^test(?::|$)/.test(name) || RUNNER_SCRIPT_RE.test(text)) {
      out.push(
        finding(
          "no-unit-tests",
          "package.json",
          `script "${name}" runs tests: this repo has no unit tests`,
        ),
      );
    }
  }
  return out;
}

function checkPythonConfig(repo: Repo): Finding[] {
  const out: Finding[] = [];
  const manifests = repo.match(
    /(?:^|\/)(?:requirements[\w.-]*\.txt|pyproject\.toml|Pipfile)$/,
  );
  for (const rel of manifests) {
    const text = repo.read(rel);
    if (
      PY_RUNNER_RE.test(text) ||
      text.includes("[tool.pytest") ||
      /["']pytest[=<>~\s"']/.test(text)
    ) {
      out.push(
        finding(
          "no-unit-tests",
          rel,
          "pytest/test runner configuration: this repo has no unit tests",
        ),
      );
    }
  }
  return out;
}

export function verifyNoUnitTests(repo: Repo): Finding[] {
  const out: Finding[] = [];
  for (const rel of repo.files) {
    if (TEST_FILE_RES.some((re) => re.test(rel))) {
      out.push(
        finding(
          "no-unit-tests",
          rel,
          "test file: delete it (verify with typecheck, lint, build and a live smoke instead)",
        ),
      );
    } else if (SOURCE_RE.test(rel) && RUNNER_IMPORT_RE.test(repo.read(rel))) {
      out.push(
        finding(
          "no-unit-tests",
          rel,
          "imports a test runner: this repo has no unit tests",
        ),
      );
    }
  }
  return [...out, ...checkDeps(repo), ...checkPythonConfig(repo)];
}
