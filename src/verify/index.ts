import { ownVersion } from "../paths.js";
import {
  finding,
  isNodeRepo,
  isPythonRepo,
  type Finding,
  type Repo,
} from "../repo.js";
import { compareBudget, readBudget, type Budget } from "./budget.js";
import { verifyConfigs } from "./configs.js";
import { verifyPackage } from "./package.js";
import { verifyPython } from "./python.js";
import { scanSuppressions } from "./suppressions.js";
import { verifyNoUnitTests } from "./tests.js";
import { verifyTsconfigs } from "./tsconfig.js";

export interface VerifyOptions {
  /** Nightly audit mode: skip checks against the repo's own installed node_modules. */
  audit: boolean;
}

function checkPythonPin(repo: Repo, budget: Budget): Finding[] {
  if (isNodeRepo(repo) || !isPythonRepo(repo)) return [];
  if (budget.lintVersion === undefined) {
    return [
      finding(
        "budget",
        "lint-budget.json",
        "Python-only repos must set lintVersion to the shared package version they follow",
      ),
    ];
  }
  if (budget.lintVersion !== ownVersion()) {
    return [
      finding(
        "budget",
        "lint-budget.json",
        `lintVersion ${budget.lintVersion} differs from the running ${ownVersion()}`,
      ),
    ];
  }
  return [];
}

export function verify(
  repo: Repo,
  options: VerifyOptions,
): { findings: Finding[]; budget: Budget } {
  const { budget, problems } = readBudget(repo);
  const scan = scanSuppressions(repo);
  const findings = [
    ...problems,
    ...verifyConfigs(repo),
    ...verifyTsconfigs(repo),
    ...verifyPackage(repo, options.audit),
    ...verifyPython(repo),
    ...scan.findings,
    ...compareBudget(budget, scan.counts),
    ...checkPythonPin(repo, budget),
    ...verifyNoUnitTests(repo),
  ];
  return { findings, budget };
}
