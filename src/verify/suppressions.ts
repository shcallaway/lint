import {
  finding,
  PYTHON_RE,
  SOURCE_RE,
  type Finding,
  type Repo,
} from "../repo.js";

export type Counts = Map<string, number>;

export interface SuppressionScan {
  findings: Finding[];
  counts: Counts;
}

const MIN_REASON = 10;
const JS_COMMENT = String.raw`(?:\/\/|\/\*|^\s*\*)\s*`;
const BANNED_JS_RE = new RegExp(
  `${JS_COMMENT}(?:eslint-(?:disable|enable)|biome-ignore|@ts-ignore|@ts-nocheck|prettier-ignore|oxfmt-ignore|oxlint-(?:enable|disable(?!-next-line)))`,
);
const OXLINT_RE = new RegExp(`${JS_COMMENT}oxlint-disable-next-line(.*)$`);
const TS_EXPECT_RE = new RegExp(`${JS_COMMENT}@ts-expect-error(.*)$`);
const RULE_RE = /^[\w@/.-]+$/;

function cleanReason(raw: string): string {
  return raw
    .replace(/\*\/\s*$/, "")
    .replace(/^[\s:-]+/, "")
    .trim();
}

function scanJsLine(
  rel: string,
  lineNo: number,
  line: string,
  counts: Counts,
): Finding[] {
  const where = `${rel}:${lineNo}`;
  if (BANNED_JS_RE.test(line)) {
    return [
      finding(
        "suppression",
        where,
        "banned directive: only oxlint-disable-next-line <rule> -- <reason> and @ts-expect-error <reason> are allowed",
      ),
    ];
  }
  const oxlint = OXLINT_RE.exec(line);
  if (oxlint !== null) {
    const body = (oxlint[1] ?? "").replace(/\*\/\s*$/, "");
    const [rule = "", ...rest] = body.split(" -- ");
    const reason = rest.join(" -- ").trim();
    const rules = rule.split(",").map((r) => r.trim());
    if (!rules.every((r) => RULE_RE.test(r)) || reason.length < MIN_REASON) {
      return [
        finding(
          "suppression",
          where,
          `oxlint-disable-next-line needs one or more comma-separated rules and "-- <reason>" of at least ${MIN_REASON} characters`,
        ),
      ];
    }
    // oxlint lets one directive cover several rules; each counts against the budget.
    for (const r of rules) bump(counts, `oxlint:${r}`);
    return [];
  }
  const expect = TS_EXPECT_RE.exec(line);
  if (expect !== null) {
    if (cleanReason(expect[1] ?? "").length < MIN_REASON) {
      return [
        finding(
          "suppression",
          where,
          `@ts-expect-error needs a reason of at least ${MIN_REASON} characters`,
        ),
      ];
    }
    bump(counts, "ts-expect-error");
  }
  return [];
}

const NOQA_RE =
  /#\s*noqa\b(?::\s*([A-Za-z]+\d+(?:\s*,\s*[A-Za-z]+\d+)*))?(.*)$/;
const FILE_NOQA_RE = /#\s*ruff:\s*noqa/;
const TYPE_IGNORE_RE = /#\s*type:\s*ignore/;
const PYRIGHT_RE = /#\s*(?:based)?pyright:\s*(.*)$/;
const PYRIGHT_IGNORE_RE = /^ignore\[([\w, ]+)\]\s*(.*)$/;

function pythonReason(rest: string): string {
  return rest.replace(/^[\s#:-]+/, "").trim();
}

function scanPythonLine(
  rel: string,
  lineNo: number,
  line: string,
  counts: Counts,
): Finding[] {
  const where = `${rel}:${lineNo}`;
  if (FILE_NOQA_RE.test(line) || TYPE_IGNORE_RE.test(line)) {
    return [
      finding(
        "suppression",
        where,
        "banned directive: use # noqa: CODE  # reason or # pyright: ignore[rule]  # reason on one line",
      ),
    ];
  }
  const noqa = NOQA_RE.exec(line);
  if (noqa !== null) return scanNoqa(where, noqa, counts);
  return scanPyright(where, line, counts);
}

function scanNoqa(
  where: string,
  noqa: RegExpExecArray,
  counts: Counts,
): Finding[] {
  const codes = (noqa[1] ?? "")
    .split(",")
    .map((code) => code.trim())
    .filter((code) => code !== "");
  if (codes.length === 0 || pythonReason(noqa[2] ?? "").length < MIN_REASON) {
    return [
      finding(
        "suppression",
        where,
        `noqa needs explicit codes and a "# reason" of at least ${MIN_REASON} characters`,
      ),
    ];
  }
  for (const code of codes) bump(counts, `noqa:${code}`);
  return [];
}

function scanPyright(where: string, line: string, counts: Counts): Finding[] {
  const pyright = PYRIGHT_RE.exec(line);
  if (pyright === null) return [];
  const ignore = PYRIGHT_IGNORE_RE.exec((pyright[1] ?? "").trim());
  if (ignore === null || pythonReason(ignore[2] ?? "").length < MIN_REASON) {
    return [
      finding(
        "suppression",
        where,
        `use "# pyright: ignore[rule]  # reason" (reason of at least ${MIN_REASON} characters)`,
      ),
    ];
  }
  for (const rule of (ignore[1] ?? "").split(","))
    bump(counts, `pyright:${rule.trim()}`);
  return [];
}

function bump(counts: Counts, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

export function scanSuppressions(repo: Repo): SuppressionScan {
  const findings: Finding[] = [];
  const counts: Counts = new Map();
  for (const rel of repo.files) {
    const isJs = SOURCE_RE.test(rel);
    if (!isJs && !PYTHON_RE.test(rel)) continue;
    const lines = repo.read(rel).split("\n");
    lines.forEach((line, index) => {
      const scan = isJs ? scanJsLine : scanPythonLine;
      findings.push(...scan(rel, index + 1, line, counts));
    });
  }
  return { findings, counts };
}
