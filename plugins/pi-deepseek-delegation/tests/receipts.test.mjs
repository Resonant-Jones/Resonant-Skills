import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { changedFiles, redact, snapshotFiles, writeReceipt } from "../server/receipts.mjs";

test("receipt store is durable and redacts secret-like output", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-deepseek-receipt-"));
  const before = snapshotFiles(root);
  fs.writeFileSync(path.join(root, "result.txt"), "result\n");
  const after = snapshotFiles(root);
  assert.deepEqual(changedFiles(before, after), ["result.txt"]);
  assert.equal(redact("DEEPSEEK_API_KEY=super-secret"), "DEEPSEEK_API_KEY=[REDACTED]");
  const receipt = writeReceipt({ artifactRoot: root, receipt: { status: "completed", mode: "analysis", integrationMode: "rpc", startedAt: "2026-07-27T00:00:00.000Z", completedAt: "2026-07-27T00:00:01.000Z", durationMs: 1000, repositoryRoot: "/tmp/repo", filesChanged: [], commandsReported: [], findings: [], verificationRequired: [], warnings: [] }, rawOutput: "DEEPSEEK_API_KEY=super-secret" });
  assert.match(fs.readFileSync(receipt.resultPath, "utf8"), /REDACTED/);
  assert.equal(JSON.parse(fs.readFileSync(receipt.receiptPath, "utf8")).status, "completed");
});
