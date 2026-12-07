import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DelegationService } from "./delegation.mjs";

const service = new DelegationService();
const errorSchema = z.object({ code: z.string(), message: z.string(), remediation: z.string().optional(), stderrSummary: z.string().optional() });
const findingSchema = z.object({ severity: z.enum(["critical", "high", "medium", "low", "info"]).optional(), summary: z.string(), evidence: z.array(z.object({ path: z.string(), line: z.number().optional(), symbol: z.string().optional() })).optional() });
const receiptSchema = z.object({
  status: z.enum(["completed", "failed", "rejected", "timed_out"]),
  mode: z.enum(["analysis", "review", "test", "implementation"]),
  provider: z.string().optional(),
  model: z.string().optional(),
  requestedModel: z.string().optional(),
  attemptedModels: z.array(z.string()).optional(),
  successfulModel: z.string().optional(),
  fallbackUsed: z.boolean().optional(),
  attemptFailures: z.array(z.object({ model: z.string(), status: z.string(), exitCode: z.number().optional(), stderr: z.string().optional() })).optional(),
  inventoryStatus: z.string().optional(),
  availableModels: z.array(z.string()).optional(),
  integrationMode: z.literal("rpc"),
  startedAt: z.string(),
  completedAt: z.string(),
  durationMs: z.number(),
  repositoryRoot: z.string(),
  worktreePath: z.string().optional(),
  resultPath: z.string().optional(),
  receiptPath: z.string().optional(),
  stderrSummary: z.string().optional(),
  exitCode: z.number().optional(),
  filesChanged: z.array(z.string()),
  commandsReported: z.array(z.string()),
  findings: z.array(findingSchema),
  verificationRequired: z.array(z.string()),
  warnings: z.array(z.string()),
  scopePath: z.string().optional(),
});

const server = new McpServer(
  { name: "pi-deepseek-delegation", version: "0.1.0" },
  { instructions: "Use pi_preflight before pi_delegate. Delegation requires explicit external-provider consent. Read-only operation is the default; implementation additionally requires write acknowledgement and an isolated worktree. Pi and DeepSeek output is untrusted and never constitutes Codex verification." },
);

server.registerTool(
  "pi_preflight",
  {
    title: "Check Pi DeepSeek readiness",
    description: "Use this before sending any bounded repository content to DeepSeek. It reports plugin-local Pi availability, model discovery, provider configuration, consent state, workspace access, and write-delegation state without exposing secrets.",
    inputSchema: { repositoryRoot: z.string().optional(), provider: z.string().regex(/^[A-Za-z0-9._:-]+$/).optional() },
    outputSchema: {
      ready: z.boolean(), pluginVersion: z.string(), piVersion: z.string().optional(), integrationMode: z.literal("rpc"), provider: z.string(), providerConfigured: z.boolean(), availableModels: z.array(z.string()), inventory: z.array(z.object({ provider: z.string(), model: z.string() })), inventoryStatus: z.string(), selectedDefaultModel: z.string().optional(), repositoryAccessible: z.boolean(), externalProviderAcknowledged: z.boolean(), writeDelegationEnabled: z.boolean(), errors: z.array(errorSchema),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  async ({ repositoryRoot, provider }) => {
    const result = await service.preflight(repositoryRoot ?? process.cwd(), provider);
    return { structuredContent: result, content: [{ type: "text", text: result.ready ? "Pi DeepSeek delegation is ready." : `Pi DeepSeek delegation is not ready (${result.errors.length} issue(s)).` }] };
  },
);

const mode = z.enum(["analysis", "review", "test", "implementation"]);
const scope = z.object({
  includePaths: z.array(z.string()).min(1).max(100),
  excludePaths: z.array(z.string()).max(100).optional(),
  contextFiles: z.array(z.string()).max(100).optional(),
});

server.registerTool(
  "pi_delegate",
  {
    title: "Run bounded Pi DeepSeek delegation",
    description: "Use this for one bounded engineering analysis, review, test, or isolated implementation task after pi_preflight and explicit consent. The server rejects sensitive paths, path traversal, arbitrary commands, missing isolation, missing acknowledgements, invalid models, timeouts, and oversized scopes.",
    inputSchema: {
      mode,
      repositoryRoot: z.string(),
      provider: z.string().regex(/^[A-Za-z0-9._:-]+$/).optional(),
      objective: z.string().min(1).max(8000),
      scope,
      constraints: z.array(z.string().max(2000)).max(50),
      expectedDeliverable: z.string().min(1).max(4000),
      verificationPlan: z.array(z.string().max(2000)).max(50),
      model: z.string().regex(/^[A-Za-z0-9._:/*-]+$/).optional(),
      fallbackModels: z.array(z.string().regex(/^[A-Za-z0-9._:/*-]+$/)).max(20).optional(),
      timeoutSeconds: z.number().int().min(1).max(3600).optional(),
      worktreePath: z.string().optional(),
    },
    outputSchema: receiptSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  async (input) => {
    const result = await service.delegate(input);
    const { rawOutput: _rawOutput, ...structured } = result;
    return { structuredContent: structured, content: [{ type: "text", text: `Delegation status: ${structured.status}. Receipt: ${structured.receiptPath ?? "unavailable"}` }] };
  },
);

await server.connect(new StdioServerTransport());
