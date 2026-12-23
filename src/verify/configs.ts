import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { asStringArray, deepEqual, isRecord, parseJsonc } from "../json.js";
import { packagePath } from "../paths.js";
import { finding, isNodeRepo, type Finding, type Repo } from "../repo.js";

const OXLINT_CONFIG_RE =
  /(?:^|\/)(?:\.oxlintrc\.jsonc?|oxlint\.json|oxlint\.config\.[cm]?[jt]s)$/;
const BANNED_CONFIG_RE =
  /(?:^|\/)(?:biome\.jsonc?|\.eslintrc(?:\.[a-z]+)?|\.eslintignore|eslint\.config\.[cm]?[jt]s|\.prettierrc(?:\.[a-z0-9]+)?|prettier\.config\.[cm]?[jt]s|\.prettierignore|\.oxlintignore|\.oxfmtignore)$/;
const OXFMT_CONFIG_RE =
  /(?:^|\/)(?:\.oxfmtrc\.jsonc?|oxfmt\.config\.[cm]?[jt]s)$/;
const KNIP_CONFIG_RE =
  /(?:^|\/)(?:knip\.jsonc?|\.knip\.jsonc?|knip\.config\.[cm]?[jt]s)$/;
const STUB_EXTENDS_RE =
  /^(?:\.{1,2}\/)+node_modules\/@shcallaway\/lint\/oxlint\.json$/;
const GUI_APP_EXTENDS_RE =
  /^(?:\.{1,2}\/)+node_modules\/@shcallaway\/lint\/oxlint-gui-app\.json$/;
const KNIP_FORBIDDEN_KEYS = [
  "ignore",
  "ignoreFiles",
  "ignoreIssues",
  "ignoreExportsUsedInFile",
  "ignoreMembers",
  "ignoreWorkspaces",
  "rules",
  "include",
  "exclude",
];

export function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function checkOxlintStub(repo: Repo, rel: string): Finding[] {
  if (!/\.jsonc?$/.test(rel)) {
    return [
      finding(
        "oxlint-config",
        rel,
        "JS/TS oxlint config files are not allowed; use the .oxlintrc.json stub",
      ),
    ];
  }
  const config = repo.readJson(rel);
  const extendsList =
    config === undefined ? [] : asStringArray(config["extends"]);
  const keys = config === undefined ? [] : Object.keys(config);
  const target = extendsList[0] ?? "";
  const allowed = repo.isSelf
    ? target === "./oxlint.json"
    : STUB_EXTENDS_RE.test(target);
  // An app on @shcallaway/gui may add the one shared no-styling config.
  const extra = extendsList[1];
  const extraAllowed =
    extendsList.length === 1 ||
    (extendsList.length === 2 &&
      !repo.isSelf &&
      extra !== undefined &&
      GUI_APP_EXTENDS_RE.test(extra));
  if (keys.length === 1 && extraAllowed && allowed) return [];
  return [
    finding(
      "oxlint-config",
      rel,
      'must be exactly {"extends": ["./node_modules/@shcallaway/lint/oxlint.json"]} (an app on @shcallaway/gui adds "./node_modules/@shcallaway/lint/oxlint-gui-app.json" as a second entry): no local rules, overrides, plugins or ignorePatterns',
    ),
  ];
}

function checkOxfmtConfig(repo: Repo, rel: string): Finding[] {
  const expected: unknown = parseJsonc(
    readFileSync(packagePath("oxfmt.json"), "utf8"),
  );
  const actual = repo.readJson(rel);
  if (isRecord(expected) && actual !== undefined) {
    const { ["$schema"]: _schema, ...wanted } = expected;
    const { ["$schema"]: _actualSchema, ...given } = actual;
    if (deepEqual(wanted, given)) return [];
  }
  return [
    finding(
      "oxfmt-config",
      rel,
      "a local oxfmt config must be identical to the package oxfmt.json (or be removed)",
    ),
  ];
}

function checkKnipConfig(repo: Repo, rel: string): Finding[] {
  if (!/\.jsonc?$/.test(rel)) {
    return [
      finding(
        "knip-config",
        rel,
        "knip config must be JSON so it can be checked",
      ),
    ];
  }
  const config = repo.readJson(rel) ?? {};
  return KNIP_FORBIDDEN_KEYS.filter((key) => key in config).map((key) =>
    finding(
      "knip-config",
      rel,
      `knip option "${key}" hides findings and is not allowed`,
    ),
  );
}

export function verifyConfigs(repo: Repo): Finding[] {
  const out: Finding[] = [];
  const oxlintFiles = repo.match(OXLINT_CONFIG_RE);
  if (isNodeRepo(repo) && !oxlintFiles.includes(".oxlintrc.json")) {
    out.push(finding("oxlint-config", ".oxlintrc.json", "missing root stub"));
  }
  for (const rel of oxlintFiles) {
    if (repo.isSelf && rel === "oxlint.json") continue;
    out.push(...checkOxlintStub(repo, rel));
  }
  for (const rel of repo.match(OXFMT_CONFIG_RE))
    out.push(...checkOxfmtConfig(repo, rel));
  for (const rel of repo.match(KNIP_CONFIG_RE))
    out.push(...checkKnipConfig(repo, rel));
  for (const rel of repo.match(BANNED_CONFIG_RE)) {
    out.push(
      finding(
        "banned-config",
        rel,
        "replaced by the shared Oxlint/Oxfmt config; delete this file",
      ),
    );
  }
  return out;
}
