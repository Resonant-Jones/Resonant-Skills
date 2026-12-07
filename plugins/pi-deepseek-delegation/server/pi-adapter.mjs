import { fileURLToPath } from "node:url";
import path from "node:path";
import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { PI_VERSION } from "./security.mjs";

function piPaths() {
  try {
    const rpcEntry = fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent/rpc-entry"));
    return { rpcEntry, cli: path.join(path.dirname(rpcEntry), "cli.js") };
  } catch {
    return { rpcEntry: null, cli: null };
  }
}

function parseJsonl(stream, onEvent, onEnd) {
  const decoder = new StringDecoder("utf8");
  let buffer = "";
  const consume = (chunk) => {
    buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);
    while (true) {
      const index = buffer.indexOf("\n");
      if (index < 0) break;
      let line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.endsWith("\r")) line = line.slice(0, -1);
      if (line.trim()) {
        try { onEvent(JSON.parse(line)); } catch { /* preserve malformed worker output as stderr-like data */ }
      }
    }
  };
  stream.on("data", consume);
  stream.on("end", () => {
    buffer += decoder.end();
    if (buffer.trim()) {
      try { onEvent(JSON.parse(buffer)); } catch { /* ignored */ }
    }
    onEnd?.();
  });
}

function textFromMessage(message) {
  if (!message || message.role !== "assistant") return "";
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content.filter((item) => item?.type === "text").map((item) => item.text ?? "").join("");
}

const IDENTIFIER = /^[A-Za-z0-9._:/*-]+$/;

export function parseModelInventory(stdout, { provider } = {}) {
  const models = [];
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^(no|error|warning|failed|unable|permission|forbidden|invalid)\b/i.test(trimmed) || trimmed.includes("/") || trimmed.includes("\\")) continue;
    const fields = trimmed.split(/\s+/);
    if (fields.length < 2 || fields[0].toLowerCase() === "provider" || fields[1].toLowerCase() === "model") continue;
    const rowProvider = fields[0];
    const model = fields[1];
    if (!IDENTIFIER.test(rowProvider) || !IDENTIFIER.test(model)) continue;
    if (provider && rowProvider !== provider) continue;
    models.push({ provider: rowProvider, model });
  }
  return [...new Map(models.map((entry) => [`${entry.provider}\0${entry.model}`, entry])).values()];
}

function inventoryRemediation(stderr) {
  if (/(EPERM|EACCES|permission denied|settings?.*lock|lock.*settings?)/i.test(stderr ?? "")) {
    return "Pi could not access its settings or settings lock. Configure PI_CODING_AGENT_DIR to an operator-owned writable directory outside the repository, then retry; do not delete or bypass the lock automatically.";
  }
  return undefined;
}

export class PiRpcAdapter {
  constructor({ env = process.env, spawnImpl = spawn } = {}) {
    this.env = env;
    this.spawnImpl = spawnImpl;
  }

  dependencyStatus() {
    const paths = piPaths();
    return { installed: Boolean(paths.rpcEntry), piVersion: paths.rpcEntry ? PI_VERSION : undefined, ...paths };
  }

  listModels({ provider = "deepseek", timeoutMs = 8000 } = {}) {
    const { cli } = piPaths();
    if (!cli) return Promise.resolve({ models: [], provider, status: "unavailable", error: "Pi dependency is not installed." });
    return new Promise((resolve) => {
      const child = this.spawnImpl(process.execPath, [cli, "--list-models", provider], { env: this.env, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const finish = (result) => { if (settled) return; settled = true; resolve({ provider, ...result }); };
      const timer = setTimeout(() => { child.kill("SIGTERM"); finish({ models: [], status: "timed_out", error: "Pi model listing timed out." }); }, timeoutMs);
      child.stdout?.on("data", (chunk) => { stdout += chunk; });
      child.stderr?.on("data", (chunk) => { stderr += chunk; });
      child.on("error", (error) => { clearTimeout(timer); finish({ models: [], status: "unavailable", error: error.message, stderr: stderr.slice(0, 2000), remediation: inventoryRemediation(stderr) }); });
      child.on("close", (code) => {
        clearTimeout(timer);
        const models = parseModelInventory(stdout, { provider });
        const boundedStderr = stderr.slice(0, 2000);
        const status = models.length ? "available" : code === 0 ? "empty" : "unavailable";
        finish({ models, status, stderr: boundedStderr, exitCode: code ?? 1, ...(inventoryRemediation(boundedStderr) ? { remediation: inventoryRemediation(boundedStderr) } : {}), ...(status === "unavailable" ? { error: boundedStderr || "Pi model inventory is unavailable." } : {}) });
      });
    });
  }

  run({ cwd, provider = "deepseek", model, mode, prompt, timeoutSeconds = 180, maxOutputBytes = 512 * 1024 }) {
    const { rpcEntry } = piPaths();
    if (!rpcEntry) return Promise.resolve({ status: "failed", stderr: "Pi dependency is not installed.", exitCode: 127, integrationMode: "rpc" });
    const tools = mode === "implementation" ? "read,write,edit,grep,find,ls,bash" : mode === "test" ? "read,grep,find,ls,bash" : "read,grep,find,ls";
    const args = [rpcEntry, "--provider", provider, "--model", model, "--thinking", "high", "--no-session", "--no-extensions", "--no-skills", "--no-context-files", "--tools", tools];
    return new Promise((resolve) => {
      const started = Date.now();
      const child = this.spawnImpl(process.execPath, args, { cwd, env: this.env, stdio: ["pipe", "pipe", "pipe"] });
      let output = "";
      let stderr = "";
      let settled = false;
      let sawAgentEnd = false;
      let exitCode;
      let outputLimitExceeded = false;
      const appendOutput = (value) => {
        if (outputLimitExceeded) return;
        const candidate = output + (value ?? "");
        if (Buffer.byteLength(candidate, "utf8") > maxOutputBytes) {
          outputLimitExceeded = true;
          output = Buffer.from(candidate, "utf8").subarray(0, maxOutputBytes).toString("utf8");
          stderr += `\nPi output exceeded the ${maxOutputBytes}-byte limit.`;
          try { child.stdin?.write(`${JSON.stringify({ type: "abort" })}\n`); } catch {}
          try { child.kill("SIGTERM"); } catch {}
          finish("failed", { outputLimitExceeded: true });
          return;
        }
        output = candidate;
      };
      const finish = (status, extra = {}) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ status, output, stderr, exitCode, durationMs: Date.now() - started, integrationMode: "rpc", ...extra });
      };
      const timer = setTimeout(() => {
        try { child.stdin?.write(`${JSON.stringify({ type: "abort" })}\n`); } catch {}
        try { child.kill("SIGTERM"); } catch {}
        finish("timed_out", { stderr: `${stderr}\nPi delegation timed out after ${timeoutSeconds} seconds.` });
      }, timeoutSeconds * 1000);
      child.stdout?.on("error", () => {});
      child.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });
      parseJsonl(child.stdout, (event) => {
        if (event.type === "message_update" && event.assistantMessageEvent?.type === "text_delta") appendOutput(event.assistantMessageEvent.delta);
        if (event.type === "message_end") {
          const messageText = textFromMessage(event.message);
          if (messageText) { output = ""; appendOutput(messageText); }
        }
        if (event.type === "agent_end") {
          sawAgentEnd = true;
          for (const message of event.messages ?? []) {
            const messageText = textFromMessage(message);
            if (messageText) { output = ""; appendOutput(messageText); }
          }
        }
        if (event.type === "agent_settled" && sawAgentEnd) {
          try { child.stdin?.end(); } catch {}
        }
      });
      child.on("error", (error) => finish("failed", { stderr: `${stderr}\n${error.message}`, exitCode: 1 }));
      child.on("close", (code) => {
        exitCode = code ?? 1;
        if (settled) return;
        if (exitCode !== 0) finish("failed");
        else if (!output.trim()) finish("failed", { stderr: `${stderr}\nPi returned empty output.` });
        else finish("completed");
      });
      child.stdin.write(`${JSON.stringify({ type: "prompt", message: prompt })}\n`);
    });
  }
}

export { piPaths };
