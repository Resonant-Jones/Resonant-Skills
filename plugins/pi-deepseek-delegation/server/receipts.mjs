import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function nowIso() { return new Date().toISOString(); }

export function snapshotFiles(root) {
  const result = new Map();
  const walk = (current, relative = "") => {
    if (!fs.existsSync(current)) return;
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      if (relative === ".git" || relative.startsWith(".git/")) return;
      for (const entry of fs.readdirSync(current)) walk(path.join(current, entry), relative ? path.join(relative, entry) : entry);
      return;
    }
    if (stat.isFile()) {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(current)).digest("hex");
      result.set(relative, `${stat.size}:${hash}`);
    }
  };
  walk(root);
  return result;
}

export function changedFiles(before, after) {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((name) => before.get(name) !== after.get(name)).sort();
}

export function redact(text) {
  if (!text) return "";
  return String(text)
    .replace(/(DEEPSEEK_API_KEY|[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PRIVATE_KEY)[A-Z0-9_]*)\s*[:=]\s*[^\s,]+/gi, "$1=[REDACTED]")
    .replace(/(sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{12,})/g, "[REDACTED]");
}

export function writeReceipt({ artifactRoot, receipt, rawOutput = "", stderr = "" }) {
  fs.mkdirSync(artifactRoot, { recursive: true });
  const stamp = receipt.startedAt.replace(/[-:.TZ]/g, "").slice(0, 17);
  const prefix = path.join(artifactRoot, `${stamp}-${receipt.mode}`);
  const resultPath = `${prefix}.md`;
  const receiptPath = `${prefix}.json`;
  fs.writeFileSync(resultPath, redact(rawOutput), { mode: 0o600 });
  const durable = { ...receipt, resultPath, stderrSummary: redact(stderr).slice(0, 4000) || undefined };
  fs.writeFileSync(receiptPath, `${JSON.stringify(durable, null, 2)}\n`, { mode: 0o600 });
  return { ...durable, receiptPath };
}

export function extractFindings(rawOutput) {
  const section = rawOutput.match(/## Findings or Changes\s*([\s\S]*?)(?:\n## |$)/i)?.[1]?.trim();
  if (!section || section === "None" || section === "None reported.") return [];
  return [{ severity: "info", summary: section.slice(0, 1200) }];
}
