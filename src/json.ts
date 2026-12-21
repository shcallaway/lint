export type JsonObject = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

type Scan = { out: string; index: number };

function skipString(text: string, scan: Scan): void {
  const quote = text.charAt(scan.index);
  scan.out += quote;
  scan.index += 1;
  while (scan.index < text.length) {
    const ch = text.charAt(scan.index);
    scan.out += ch;
    scan.index += 1;
    if (ch === "\\") {
      scan.out += text.charAt(scan.index);
      scan.index += 1;
    } else if (ch === quote) {
      return;
    }
  }
}

function skipComment(text: string, scan: Scan): boolean {
  const pair = text.slice(scan.index, scan.index + 2);
  if (pair === "//") {
    const end = text.indexOf("\n", scan.index);
    scan.index = end === -1 ? text.length : end;
    return true;
  }
  if (pair === "/*") {
    const end = text.indexOf("*/", scan.index + 2);
    scan.index = end === -1 ? text.length : end + 2;
    return true;
  }
  return false;
}

/** Strips comments and trailing commas so JSONC parses as plain JSON. */
export function stripJsonc(text: string): string {
  const scan: Scan = { out: "", index: 0 };
  while (scan.index < text.length) {
    const ch = text.charAt(scan.index);
    if (ch === '"' || ch === "'") {
      skipString(text, scan);
    } else if (!skipComment(text, scan)) {
      scan.out += ch;
      scan.index += 1;
    }
  }
  return scan.out.replace(/,(\s*[}\]])/g, "$1");
}

export function parseJsonc(text: string): unknown {
  return JSON.parse(stripJsonc(text));
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every((key) => key in b && deepEqual(a[key], b[key]));
  }
  return a === b;
}
