import { echo, type RunResult } from "../exec.js";

export interface StepOutcome {
  name: string;
  ok: boolean;
}

export function report(name: string, ok: boolean): StepOutcome {
  process.stdout.write(`${ok ? "PASS" : "FAIL"} ${name}\n\n`);
  return { name, ok };
}

export function begin(name: string): void {
  process.stdout.write(`==> ${name}\n`);
}

/** Runs a step whose output should be shown as-is; ok when the exit status is 0. */
export function plainStep(name: string, runner: () => RunResult): StepOutcome {
  begin(name);
  const result = runner();
  echo(result);
  return report(name, result.status === 0);
}
