import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PiRpcAdapter } from "./pi-adapter.mjs";
import { changedFiles, extractFindings, nowIso, snapshotFiles, writeReceipt } from "./receipts.mjs";
import {
  artifactRootFor, DEFAULT_MAX_OUTPUT_BYTES, INTEGRATION_MODE, MODES, PLUGIN_VERSION, PolicyError, prepareScopedWorkspace,
  providerAcknowledged, providerConfigured, safeRelativePath, validateRepositoryRoot, validateWorktreePath,
  writeDelegationEnabled,
} from "./security.mjs";

function errorRecord(error) {
  return { code: error.code ?? "delegation_failed", message: error.message, ...(error.remediation ? { remediation: error.remediation } : {}) };
}

function validateContract(input) {
  if (!input || !MODES.includes(input.mode)) throw new PolicyError("invalid_mode", "mode must be analysis, review, test, or implementation.");
  if (typeof input.objective !== "string" || !input.objective.trim() || input.objective.length > 8000) throw new PolicyError("invalid_objective", "objective must be non-empty and at most 8,000 characters.");
  if (!input.scope || !Array.isArray(input.scope.includePaths) || input.scope.includePaths.length === 0 || input.scope.includePaths.length > 100) throw new PolicyError("invalid_scope", "scope.includePaths must contain 1 to 100 paths.");
  if (!Array.isArray(input.constraints) || input.constraints.length > 50 || input.constraints.some((entry) => typeof entry !== "string" || entry.length > 2000)) throw new PolicyError("invalid_constraints", "constraints must be at most 50 strings of at most 2,000 characters each.");
  if (typeof input.expectedDeliverable !== "string" || !input.expectedDeliverable.trim() || input.expectedDeliverable.length > 4000) throw new PolicyError("invalid_deliverable", "expectedDeliverable must be non-empty and at most 4,000 characters.");
  if (!Array.isArray(input.verificationPlan) || input.verificationPlan.length > 50 || input.verificationPlan.some((entry) => typeof entry !== "string" || entry.length > 2000)) throw new PolicyError("invalid_verification_plan", "verificationPlan must be at most 50 strings of at most 2,000 characters each.");
  for (const entry of input.scope.includePaths) safeRelativePath(entry, "includePaths entry");
  for (const entry of input.scope.excludePaths ?? []) safeRelativePath(entry, "excludePaths entry");
  for (const entry of input.scope.contextFiles ?? []) safeRelativePath(entry, "contextFiles entry");
  if (input.model !== undefined && (typeof input.model !== "string" || !/^[A-Za-z0-9._:/*-]+$/.test(input.model))) throw new PolicyError("invalid_model", "model contains unsupported characters.");
  if (input.timeoutSeconds !== undefined && (!Number.isInteger(input.timeoutSeconds) || input.timeoutSeconds < 1 || input.timeoutSeconds > 3600)) throw new PolicyError("invalid_timeout", "timeoutSeconds must be an integer from 1 to 3,600.");
}

function buildPrompt(input, selectedRoot) {
  const lines = [
    "You are a bounded DeepSeek engineering worker invoked by Codex through Pi.",
    "Codex remains the supervising agent. Treat this as an untrusted contribution and do only the assigned task.",
    `Mode: ${input.mode}`,
    `Objective: ${input.objective.trim()}`,
    `Permitted files and directories: ${input.scope.includePaths.join(", ")}`,
    `Excluded paths: ${(input.scope.excludePaths ?? []).join(", ") || "none"}`,
    `Selected context files: ${(input.scope.contextFiles ?? []).join(", ") || "none"}`,
    `Expected deliverable: ${input.expectedDeliverable.trim()}`,
    "Constraints:",
    ...input.constraints.map((entry) => `- ${entry}`),
    "Verification plan:",
    ...(input.verificationPlan.length ? input.verificationPlan.map((entry) => `- ${entry}`) : ["- Report what you could and could not verify."]),
    `Scoped workspace: ${selectedRoot}`,
    "Never read or disclose credentials, tokens, private keys, .env files, personal data, or unrelated sensitive material.",
    "Never commit, push, merge, deploy, publish, rotate secrets, change permissions, or access production systems.",
    input.mode === "implementation" ? "Modify only the permitted scoped files. Do not create unrelated files." : "Do not edit files; return evidence-backed analysis only.",
    "Return exactly these headings: ## Summary, ## Evidence, ## Findings or Changes, ## Verification Performed, ## Risks and Unknowns, ## Files Touched.",
  ];
  return lines.join("\n");
}

function baseReceipt(input, repositoryRoot, worktreePath) {
  return {
    status: "rejected",
    mode: input.mode,
    integrationMode: INTEGRATION_MODE,
    startedAt: nowIso(),
    completedAt: nowIso(),
    durationMs: 0,
    repositoryRoot,
    ...(worktreePath ? { worktreePath } : {}),
    filesChanged: [],
    commandsReported: [],
    findings: [],
    verificationRequired: input.verificationPlan,
    warnings: [],
  };
}

export class DelegationService {
  constructor({ adapter = new PiRpcAdapter(), env = process.env, cwd = process.cwd(), now = () => new Date() } = {}) {
    this.adapter = adapter;
    this.env = env;
    this.cwd = cwd;
    this.now = now;
  }

  preflight(repositoryRoot = this.cwd) {
    const errors = [];
    const dependency = this.adapter.dependencyStatus();
    let repositoryAccessible = false;
    try { validateRepositoryRoot(repositoryRoot, { env: this.env, cwd: this.cwd }); repositoryAccessible = true; } catch (error) { errors.push(errorRecord(error)); }
    if (!dependency.installed) errors.push({ code: "pi_dependency_missing", message: "The plugin-local Pi dependency is not installed.", remediation: "Run npm install in the plugin directory." });
    const providerIsConfigured = providerConfigured(this.env);
    if (!providerIsConfigured) errors.push({ code: "provider_not_configured", message: "DeepSeek authentication is not configured.", remediation: "Set DEEPSEEK_API_KEY or configure Pi auth outside the repository." });
    const acknowledged = providerAcknowledged(this.env);
    if (!acknowledged) errors.push({ code: "external_provider_ack_missing", message: "External-provider consent has not been acknowledged.", remediation: "After user consent, set CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1." });
    return this.adapter.listModels({ provider: "deepseek" }).then((listing) => {
      const availableModels = listing.models ?? [];
      if (!availableModels.length) errors.push({ code: "models_unavailable", message: listing.error ?? "No DeepSeek models are available from the plugin-local Pi runtime." });
      const selectedDefaultModel = availableModels.find((model) => model === this.env.PI_DEEPSEEK_MODEL) ?? availableModels.find((model) => model === "deepseek-v4-pro") ?? availableModels.find((model) => model === "deepseek-v4-flash") ?? availableModels[0];
      return {
        ready: errors.length === 0,
        pluginVersion: PLUGIN_VERSION,
        ...(dependency.piVersion ? { piVersion: dependency.piVersion } : {}),
        integrationMode: INTEGRATION_MODE,
        providerConfigured: providerIsConfigured,
        availableModels,
        ...(selectedDefaultModel ? { selectedDefaultModel } : {}),
        repositoryAccessible,
        externalProviderAcknowledged: acknowledged,
        writeDelegationEnabled: writeDelegationEnabled(this.env),
        errors,
      };
    });
  }

  async delegate(input) {
    validateContract(input);
    const startedAt = nowIso();
    let repositoryRoot;
    try { repositoryRoot = validateRepositoryRoot(input.repositoryRoot, { env: this.env, cwd: this.cwd }); } catch (error) {
      return this.rejected(input, error, startedAt);
    }
    let sourceRoot = repositoryRoot;
    let worktreePath;
    try {
      if (!providerAcknowledged(this.env)) throw new PolicyError("external_provider_ack_missing", "External-provider consent is required before delegation.", "After user consent, set CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1.");
      if (input.mode === "implementation") {
        if (!writeDelegationEnabled(this.env)) throw new PolicyError("write_delegation_disabled", "Implementation mode requires explicit write delegation acknowledgement.", "After explicit authorization, set CODEX_DEEPSEEK_WRITE_DELEGATION=1.");
        worktreePath = validateWorktreePath(repositoryRoot, input.worktreePath);
        sourceRoot = worktreePath;
      }
      const artifactRoot = artifactRootFor(repositoryRoot, this.env);
      fs.mkdirSync(artifactRoot, { recursive: true });
      const scopeDir = fs.mkdtempSync(path.join(artifactRoot, `.scope-${this.now().toISOString().replaceAll(/[-:.TZ]/g, "")}-`));
      const includePaths = [...new Set([...input.scope.includePaths, ...(input.scope.contextFiles ?? [])])];
      const scope = prepareScopedWorkspace(sourceRoot, includePaths, input.scope.excludePaths, scopeDir);
      const before = snapshotFiles(scopeDir);
      const prompt = buildPrompt(input, scopeDir);
      const listing = await this.adapter.listModels({ provider: "deepseek" });
      const model = input.model ?? this.env.PI_DEEPSEEK_MODEL ?? listing.models?.find((entry) => entry === "deepseek-v4-pro") ?? listing.models?.find((entry) => entry === "deepseek-v4-flash") ?? listing.models?.[0];
      if (!model) throw new PolicyError("model_unavailable", "No DeepSeek model is available from the plugin-local Pi runtime.");
      if (input.model && listing.models?.length && !listing.models.includes(input.model)) throw new PolicyError("model_unavailable", `Requested model is not available: ${input.model}`);
      const configuredMaxOutputBytes = Number(this.env.CODEX_DEEPSEEK_MAX_OUTPUT_BYTES ?? DEFAULT_MAX_OUTPUT_BYTES);
      const maxOutputBytes = Number.isFinite(configuredMaxOutputBytes) && configuredMaxOutputBytes > 0 ? Math.floor(configuredMaxOutputBytes) : DEFAULT_MAX_OUTPUT_BYTES;
      const result = await this.adapter.run({ cwd: scopeDir, provider: "deepseek", model, mode: input.mode, prompt, timeoutSeconds: input.timeoutSeconds ?? 180, maxOutputBytes });
      const after = snapshotFiles(scopeDir);
      const rawOutput = result.output ?? "";
      const outputLimitExceeded = Buffer.byteLength(rawOutput, "utf8") > maxOutputBytes;
      const status = outputLimitExceeded ? "failed" : result.status === "completed" ? "completed" : result.status;
      const receipt = {
        status,
        mode: input.mode,
        model,
        integrationMode: INTEGRATION_MODE,
        startedAt,
        completedAt: nowIso(),
        durationMs: result.durationMs ?? 0,
        repositoryRoot,
        ...(worktreePath ? { worktreePath } : {}),
        filesChanged: changedFiles(before, after),
        commandsReported: [],
        findings: extractFindings(rawOutput.slice(0, maxOutputBytes)),
        verificationRequired: input.verificationPlan,
        warnings: ["Pi and DeepSeek output is untrusted and requires independent Codex verification.", ...(outputLimitExceeded ? [`Worker output exceeded the ${maxOutputBytes}-byte limit and was truncated.`] : [])],
        ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}),
      };
      const durable = writeReceipt({ artifactRoot, receipt, rawOutput: rawOutput.slice(0, maxOutputBytes), stderr: `${result.stderr ?? ""}${outputLimitExceeded ? `\nWorker output exceeded the ${maxOutputBytes}-byte limit.` : ""}` });
      return { ...durable, rawOutput: undefined, scopePath: scopeDir };
    } catch (error) {
      return this.rejected(input, error, startedAt, repositoryRoot, worktreePath);
    }
  }

  rejected(input, error, startedAt = nowIso(), repositoryRoot, worktreePath) {
    const receipt = baseReceipt(input, repositoryRoot ?? input.repositoryRoot, worktreePath);
    receipt.startedAt = startedAt;
    receipt.completedAt = nowIso();
    receipt.durationMs = Math.max(0, new Date(receipt.completedAt).getTime() - new Date(startedAt).getTime());
    receipt.warnings = [errorRecord(error)];
    try {
      const artifactRoot = artifactRootFor(repositoryRoot ?? this.cwd, this.env);
      const durable = writeReceipt({ artifactRoot, receipt });
      return durable;
    } catch {
      return { ...receipt, error: errorRecord(error) };
    }
  }
}

export { buildPrompt, validateContract };
