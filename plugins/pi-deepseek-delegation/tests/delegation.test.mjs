import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DelegationService } from "../server/delegation.mjs";
import { parseModelInventory } from "../server/pi-adapter.mjs";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-deepseek-test-"));
  const repo = path.join(root, "repo");
  const sibling = path.join(root, "worktree");
  const artifact = path.join(root, "artifacts");
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  fs.mkdirSync(path.join(sibling, "src"), { recursive: true });
  fs.writeFileSync(path.join(repo, "src", "main.ts"), "export const value = 1;\n");
  fs.writeFileSync(path.join(sibling, "src", "main.ts"), "export const value = 1;\n");
  return { root, repo, sibling, artifact, env: { CODEX_DEEPSEEK_WORKSPACE_ROOTS: root, CODEX_DEEPSEEK_ARTIFACT_ROOT: artifact, DEEPSEEK_API_KEY: "test-only-placeholder", CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK: "1" } };
}

class FakeAdapter {
  constructor({ runResult = { status: "completed", output: "## Summary\nDone\n## Findings or Changes\nNone\n", stderr: "", durationMs: 3, exitCode: 0 }, mutate = false } = {}) { this.runResult = runResult; this.mutate = mutate; }
  dependencyStatus() { return { installed: true, piVersion: "0.82.1" }; }
  listModels() { return Promise.resolve({ models: ["deepseek-v4-pro", "deepseek-v4-flash"] }); }
  run(request) {
    if (this.mutate) fs.writeFileSync(path.join(request.cwd, "src", "new.ts"), "export const candidate = true;\n");
    return Promise.resolve(this.runResult);
  }
}

class SequenceAdapter extends FakeAdapter {
  constructor(results, listing = { models: [{ provider: "custom", model: "first" }, { provider: "custom", model: "second" }], status: "available" }) { super(); this.results = [...results]; this.listing = listing; this.calls = []; }
  listModels() { return Promise.resolve(this.listing); }
  run(request) { this.calls.push(request.model); return Promise.resolve(this.results.shift()); }
}

function service(fixtureValue, adapter = new FakeAdapter()) {
  return new DelegationService({ adapter, env: fixtureValue.env, cwd: fixtureValue.root });
}

const contract = (fixtureValue, mode = "analysis") => ({
  mode,
  repositoryRoot: fixtureValue.repo,
  objective: "Inspect the bounded source file and report one concrete finding.",
  scope: { includePaths: ["src/main.ts"] },
  constraints: ["Do not edit files."],
  expectedDeliverable: "Evidence-backed summary with file and line references.",
  verificationPlan: ["Codex will inspect the cited file independently."],
});

test("preflight reports readiness without exposing credentials", async () => {
  const f = fixture();
  const result = await service(f).preflight(f.repo);
  assert.equal(result.ready, true);
  assert.equal(result.providerConfigured, true);
  assert.deepEqual(result.availableModels, ["deepseek-v4-pro", "deepseek-v4-flash"]);
  assert.equal("DEEPSEEK_API_KEY" in result, false);
});

test("preflight distinguishes missing provider and consent", async () => {
  const f = fixture();
  const result = await new DelegationService({ adapter: new FakeAdapter(), env: { CODEX_DEEPSEEK_WORKSPACE_ROOTS: f.root, CODEX_DEEPSEEK_ARTIFACT_ROOT: f.artifact, PI_CODING_AGENT_DIR: path.join(f.root, "no-auth") }, cwd: f.root }).preflight(f.repo);
  assert.equal(result.ready, false);
  assert.deepEqual(result.errors.map((entry) => entry.code), ["provider_not_configured", "external_provider_ack_missing"]);
});

test("preflight reports a missing plugin-local Pi dependency", async () => {
  const f = fixture();
  const adapter = new FakeAdapter();
  adapter.dependencyStatus = () => ({ installed: false });
  const result = await service(f, adapter).preflight(f.repo);
  assert.equal(result.ready, false);
  assert.equal(result.errors.some((entry) => entry.code === "pi_dependency_missing"), true);
});

test("analysis delegates only the selected scope and leaves the repository unchanged", async () => {
  const f = fixture();
  const before = fs.readFileSync(path.join(f.repo, "src", "main.ts"), "utf8");
  const result = await service(f, new FakeAdapter({ mutate: true })).delegate(contract(f));
  assert.equal(result.status, "completed");
  assert.deepEqual(result.filesChanged, ["src/new.ts"]);
  assert.equal(fs.readFileSync(path.join(f.repo, "src", "main.ts"), "utf8"), before);
  assert.equal(fs.existsSync(path.join(f.repo, "src", "new.ts")), false);
  assert.ok(fs.existsSync(result.resultPath));
  assert.ok(fs.existsSync(result.receiptPath));
});

test("implementation requires write acknowledgement and isolated worktree", async () => {
  const f = fixture();
  const input = contract(f, "implementation");
  input.worktreePath = f.sibling;
  const rejected = await service(f).delegate(input);
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.warnings[0].code, "write_delegation_disabled");

  f.env.CODEX_DEEPSEEK_WRITE_DELEGATION = "1";
  const isolated = await service(f, new FakeAdapter({ mutate: true })).delegate(input);
  assert.equal(isolated.status, "completed");
  assert.deepEqual(isolated.filesChanged, ["src/new.ts"]);
  assert.equal(fs.existsSync(path.join(f.repo, "src", "new.ts")), false);
});

test("implementation rejects the primary working tree", async () => {
  const f = fixture();
  f.env.CODEX_DEEPSEEK_WRITE_DELEGATION = "1";
  const input = contract(f, "implementation");
  input.worktreePath = f.repo;
  const result = await service(f).delegate(input);
  assert.equal(result.status, "rejected");
  assert.equal(result.warnings[0].code, "worktree_not_isolated");
});

test("failed, timed out, and empty worker results remain distinguishable", async () => {
  const f = fixture();
  const failed = await service(f, new FakeAdapter({ runResult: { status: "failed", output: "", stderr: "provider failed", exitCode: 7, durationMs: 4 } })).delegate(contract(f));
  assert.equal(failed.status, "failed");
  assert.equal(failed.exitCode, 7);
  const timedOut = await service(f, new FakeAdapter({ runResult: { status: "timed_out", output: "partial", stderr: "timeout", durationMs: 20 } })).delegate(contract(f));
  assert.equal(timedOut.status, "timed_out");
  const empty = await service(f, new FakeAdapter({ runResult: { status: "failed", output: "", stderr: "Pi returned empty output.", durationMs: 1, exitCode: 0 } })).delegate(contract(f));
  assert.equal(empty.status, "failed");
});

test("rejects unavailable models and records oversized output as failed", async () => {
  const f = fixture();
  const invalid = contract(f);
  invalid.model = "not-a-deepseek-model";
  const rejected = await service(f).delegate(invalid);
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.warnings[0].code, "model_unavailable");

  f.env.CODEX_DEEPSEEK_MAX_OUTPUT_BYTES = "10";
  const oversized = await service(f, new FakeAdapter({ runResult: { status: "completed", output: "123456789012345", stderr: "", durationMs: 2, exitCode: 0 } })).delegate(contract(f));
  assert.equal(oversized.status, "failed");
  const receipt = JSON.parse(fs.readFileSync(oversized.receiptPath, "utf8"));
  assert.match(receipt.warnings[1], /exceeded/);
});

test("parses exact rows for multiple providers and ignores prose", () => {
  assert.deepEqual(parseModelInventory(`provider model context\ndeepseek deepseek-v4-pro 1M\nopenai gpt-4.1 1M\nNo models available\n/home/user/models`, {}), [
    { provider: "deepseek", model: "deepseek-v4-pro" },
    { provider: "openai", model: "gpt-4.1" },
  ]);
});

test("explicit model is attempted when inventory is unavailable", async () => {
  const f = fixture();
  f.env.CUSTOM_API_KEY = "test-only-placeholder";
  const adapter = new SequenceAdapter([{ status: "completed", output: "done", durationMs: 1 }], { models: [], status: "unavailable", stderr: "EPERM settings lock" });
  const input = contract(f); input.provider = "custom"; input.model = "operator-model";
  const result = await service(f, adapter).delegate(input);
  assert.equal(result.status, "completed");
  assert.deepEqual(adapter.calls, ["operator-model"]);
});

test("fallback is explicit, ordered, and recorded after a timeout", async () => {
  const f = fixture();
  f.env.CUSTOM_API_KEY = "test-only-placeholder";
  const adapter = new SequenceAdapter([
    { status: "timed_out", output: "partial", stderr: "timeout", durationMs: 2 },
    { status: "completed", output: "fallback result", durationMs: 2, exitCode: 0 },
  ]);
  const input = contract(f); input.provider = "custom"; input.model = "first"; input.fallbackModels = ["second"];
  const result = await service(f, adapter).delegate(input);
  assert.equal(result.status, "completed");
  assert.equal(result.successfulModel, "second");
  assert.deepEqual(result.attemptedModels, ["first", "second"]);
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.attemptFailures[0].status, "timed_out");
});

test("fallback is not attempted for policy or authentication failures", async () => {
  const f = fixture();
  f.env.CUSTOM_API_KEY = "test-only-placeholder";
  const adapter = new SequenceAdapter([{ status: "failed", output: "", stderr: "authentication rejected", durationMs: 1, exitCode: 2 }]);
  const input = contract(f); input.provider = "custom"; input.model = "first"; input.fallbackModels = ["second"];
  const result = await service(f, adapter).delegate(input);
  assert.equal(result.status, "failed");
  assert.deepEqual(adapter.calls, ["first"]);
});
