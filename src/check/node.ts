import { dirname, posix } from "node:path";

import { echo, run, runNode } from "../exec.js";
import { asStringArray } from "../json.js";
import { ignorePatterns, packagePath, resolveBin } from "../paths.js";
import { SOURCE_RE, type Repo } from "../repo.js";
import { tsconfigFiles } from "../verify/tsconfig.js";
import { begin, plainStep, report, type StepOutcome } from "./steps.js";
import { ignoreArgs, typedSteps } from "./typed.js";

const FORMAT_GLOBS = ["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts"].map(
  (ext) => `**/*.${ext}`,
);

function oxfmtArgs(mode: "--check" | "--write"): string[] {
  return [
    mode,
    "-c",
    packagePath("oxfmt.json"),
    "--disable-nested-config",
    "--no-error-on-unmatched-pattern",
    ...FORMAT_GLOBS,
    // ignorePatterns in the shared oxfmt.json resolve against node_modules,
    // not the repo, so pass the same paths as exclusion globs.
    ...ignorePatterns().map((pattern) => `!${pattern}`),
  ];
}

function oxlintConfig(repo: Repo): string {
  return repo.isSelf ? packagePath("oxlint.json") : ".oxlintrc.json";
}

/** tsconfig files that are not the base of another tsconfig in the repo. */
function entryTsconfigs(repo: Repo): string[] {
  const files = tsconfigFiles(repo);
  const extended = new Set<string>();
  for (const rel of files) {
    const raw = repo.readJson(rel)?.["extends"];
    const specs = typeof raw === "string" ? [raw] : asStringArray(raw);
    for (const spec of specs.filter((item) => item.startsWith("."))) {
      const joined = posix.normalize(posix.join(dirname(rel), spec));
      extended.add(joined.endsWith(".json") ? joined : `${joined}.json`);
    }
  }
  return files.filter((rel) => !extended.has(rel));
}

function syntaxLint(repo: Repo): { outcome: StepOutcome; files: number } {
  begin("oxlint (syntax rules, --deny-warnings)");
  const args = [
    "-c",
    oxlintConfig(repo),
    "--deny-warnings",
    ...ignoreArgs(),
    ".",
  ];
  const result = runNode(resolveBin("oxlint", "oxlint"), args, {
    cwd: repo.root,
  });
  echo(result);
  const match = /on (\d+) files?/.exec(result.stdout);
  const files = match?.[1] === undefined ? 0 : Number(match[1]);
  return { outcome: report("oxlint", result.status === 0), files };
}

function tscSteps(repo: Repo): StepOutcome[] {
  const tsc = resolveBin("typescript", "tsc");
  return entryTsconfigs(repo).map((rel) =>
    plainStep(`tsc --noEmit -p ${rel}`, () =>
      runNode(tsc, ["--noEmit", "-p", rel], { cwd: repo.root }),
    ),
  );
}

export function checkNode(repo: Repo): StepOutcome[] {
  const outcomes: StepOutcome[] = [];
  outcomes.push(
    plainStep("oxfmt --check", () =>
      runNode(resolveBin("oxfmt", "oxfmt"), oxfmtArgs("--check"), {
        cwd: repo.root,
      }),
    ),
  );
  const syntax = syntaxLint(repo);
  outcomes.push(syntax.outcome);
  const hasTs = repo.match(SOURCE_RE).length > 0;
  if (hasTs && tsconfigFiles(repo).length > 0)
    outcomes.push(...typedSteps(repo, syntax.files));
  outcomes.push(...tscSteps(repo));
  outcomes.push(
    plainStep("knip", () =>
      runNode(resolveBin("knip", "knip"), ["--no-progress"], {
        cwd: repo.root,
      }),
    ),
  );
  return outcomes;
}

export function fixNode(repo: Repo): number {
  const fmt = run(
    process.execPath,
    [resolveBin("oxfmt", "oxfmt"), ...oxfmtArgs("--write")],
    { cwd: repo.root },
  );
  echo(fmt);
  const lint = runNode(
    resolveBin("oxlint", "oxlint"),
    ["-c", oxlintConfig(repo), "--fix", ...ignoreArgs(), "."],
    { cwd: repo.root },
  );
  echo(lint);
  return Math.max(fmt.status, lint.status);
}
