import { finding, SOURCE_RE, type Finding, type Repo } from "../repo.js";

const JS_COMMENT = String.raw`(?:\/\/|\/\*|^\s*\*)\s*`;
const JS_DIRECTIVE_RE = new RegExp(
  `${JS_COMMENT}(?:eslint-(?:disable|enable)|biome-ignore|@ts-ignore|@ts-nocheck|@ts-expect-error|prettier-ignore|oxfmt-ignore|oxlint-(?:enable|disable))`,
);
const PYTHON_DIRECTIVE_RE =
  /#\s*(?:noqa\b|ruff:\s*noqa|type:\s*ignore|(?:based)?pyright:)/;

const MESSAGE =
  "inline suppression: no exceptions are allowed. Fix the code; if the rule is wrong for a whole pattern, change it in shcallaway/lint";

/** Any inline disable, ignore or expect-error directive is a finding: there is no budget and no reasoned exception. */
export function scanSuppressions(repo: Repo): Finding[] {
  const findings: Finding[] = [];
  const pythonFiles = new Set(repo.pythonFiles);
  for (const rel of repo.files) {
    const isJs = SOURCE_RE.test(rel);
    if (!isJs && !pythonFiles.has(rel)) continue;
    const re = isJs ? JS_DIRECTIVE_RE : PYTHON_DIRECTIVE_RE;
    repo
      .read(rel)
      .split("\n")
      .forEach((line, index) => {
        if (re.test(line))
          findings.push(finding("suppression", `${rel}:${index + 1}`, MESSAGE));
      });
  }
  return findings;
}
