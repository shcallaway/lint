import type { Finding } from "./repo.js";

export function printFindings(findings: Finding[]): void {
  for (const item of findings) {
    process.stdout.write(`${item.file}: [${item.check}] ${item.message}\n`);
  }
}
