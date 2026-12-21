import { resolve } from "node:path";

import { oldPin, raisedBudgets } from "./audit.js";
import { check } from "./check/index.js";
import { fixNode } from "./check/node.js";
import { fixPython } from "./check/python.js";
import { ownVersion } from "./paths.js";
import { isNodeRepo, isPythonRepo, openRepo } from "./repo.js";
import { printFindings } from "./report.js";
import { verify } from "./verify/index.js";
import { pinnedVersion } from "./verify/package.js";

const USAGE = `shcallaway-lint ${ownVersion()}

Usage: shcallaway-lint <command> [options]

Commands:
  check     verify + format + lint + typed lint + tsc + knip (or ruff + basedpyright)
  verify    anti-tamper and repo-rule checks only (fast, no tool installs needed)
  fix       apply safe autofixes (oxfmt --write, oxlint --fix, ruff --fix)
  pin       print the @shcallaway/lint version this repo is pinned to
  audit     nightly mode: verify + check with the running (latest) version,
            plus old-pin and raised-budget detection

Options:
  --cwd <dir>      repository root (default: current directory)
  --since <date>   audit: budget baseline date (default: "30 hours ago")
  --version        print the package version
`;

interface Args {
  command: string;
  cwd: string;
  since: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { command: "", cwd: process.cwd(), since: "30 hours ago" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--cwd") {
      args.cwd = resolve(argv[i + 1] ?? ".");
      i += 1;
    } else if (arg === "--since") {
      args.since = argv[i + 1] ?? args.since;
      i += 1;
    } else if (args.command === "") {
      args.command = arg;
    }
  }
  return args;
}

function runAudit(args: Args): number {
  const repo = openRepo(args.cwd);
  const problems = [...oldPin(repo), ...raisedBudgets(repo, args.since)];
  printFindings(problems);
  const ok = check(repo, { audit: true });
  return ok && problems.length === 0 ? 0 : 1;
}

function runFix(args: Args): number {
  const repo = openRepo(args.cwd);
  const nodeStatus = isNodeRepo(repo) ? fixNode(repo) : 0;
  const pythonStatus = isPythonRepo(repo) ? fixPython(repo) : 0;
  return Math.max(nodeStatus, pythonStatus);
}

function runVerify(args: Args): number {
  const { findings } = verify(openRepo(args.cwd), { audit: false });
  printFindings(findings);
  process.stdout.write(
    findings.length === 0
      ? "verify: ok\n"
      : `verify: ${findings.length} problem(s)\n`,
  );
  return findings.length === 0 ? 0 : 1;
}

export function main(argv: string[]): number {
  const args = parseArgs(argv);
  if (argv.includes("--version")) {
    process.stdout.write(`${ownVersion()}\n`);
    return 0;
  }
  switch (args.command) {
    case "check":
      return check(openRepo(args.cwd), { audit: false }) ? 0 : 1;
    case "verify":
      return runVerify(args);
    case "fix":
      return runFix(args);
    case "audit":
      return runAudit(args);
    case "pin":
      process.stdout.write(`${pinnedVersion(openRepo(args.cwd)) ?? "none"}\n`);
      return 0;
    default:
      process.stdout.write(USAGE);
      return args.command === "" || args.command === "help" ? 0 : 2;
  }
}
