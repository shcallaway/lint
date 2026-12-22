import { hasPythonSource, isNodeRepo, type Repo } from "../repo.js";
import { printFindings } from "../report.js";
import { verify } from "../verify/index.js";
import { checkNode } from "./node.js";
import { checkPython } from "./python.js";
import { report, type StepOutcome, begin } from "./steps.js";

export interface CheckOptions {
  audit: boolean;
}

export function check(repo: Repo, options: CheckOptions): boolean {
  begin("shcallaway-lint verify");
  const { findings } = verify(repo, { audit: options.audit });
  printFindings(findings);
  const outcomes: StepOutcome[] = [report("verify", findings.length === 0)];
  if (isNodeRepo(repo)) outcomes.push(...checkNode(repo));
  if (hasPythonSource(repo)) outcomes.push(...checkPython(repo));
  const failed = outcomes.filter((outcome) => !outcome.ok);
  process.stdout.write(
    failed.length === 0
      ? "All checks passed.\n"
      : `${failed.length} check(s) failed: ${failed.map((outcome) => outcome.name).join(", ")}\n`,
  );
  return failed.length === 0;
}
