import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const MODES = ["analysis", "review", "test", "implementation"];
export const INTEGRATION_MODE = "rpc";
export const PLUGIN_VERSION = "0.1.0";
export const PI_VERSION = "0.82.1";
export const DEFAULT_MAX_OUTPUT_BYTES = 512 * 1024;
export const DEFAULT_MAX_FILES = 2000;
export const DEFAULT_MAX_SCOPE_BYTES = 10 * 1024 * 1024;

export class PolicyError extends Error {
  constructor(code, message, remediation) {
    super(message);
    this.name = "PolicyError";
    this.code = code;
    this.remediation = remediation;
  }
}

export function configuredWorkspaceRoots(env = process.env, cwd = process.cwd()) {
  const raw = env.CODEX_DEEPSEEK_WORKSPACE_ROOTS ?? env.CODEX_WORKSPACE_ROOTS;
  if (raw) return raw.split(path.delimiter).filter(Boolean).map((item) => path.resolve(item));
  return [path.resolve(cwd)];
}

export function artifactRootFor(repositoryRoot, env = process.env) {
  return path.resolve(env.CODEX_DEEPSEEK_ARTIFACT_ROOT ?? path.join(os.homedir(), ".codex", "delegations", "pi-deepseek-delegation"));
}

function within(root, candidate, allowEqual = true) {
  const relative = path.relative(root, candidate);
  return (allowEqual && relative === "") || (relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function isSensitivePath(candidate) {
  const normalized = candidate.replaceAll("\\", "/");
  const parts = normalized.split("/").filter(Boolean);
  const base = parts.at(-1) ?? "";
  if (parts.includes(".git") || parts.includes(".ssh") || parts.includes(".aws")) return true;
  if (base === ".env" || base.startsWith(".env.")) return true;
  if (base === ".git-credentials" || base === ".npmrc" || base === ".netrc" || base === "auth.json" || base === "credentials.json" || base === "secrets.json" || base === "cookies.json" || base === "keychain.json") return true;
  if (/^(id_rsa|id_ed25519|id_ecdsa)(\..*)?$/.test(base)) return true;
  if (/\.(pem|key|p12|pfx|kdbx|sqlite|db)$/i.test(base)) return true;
  if (/(^|[-_.])(secret|credential|token|password|private[-_]?key)([-_.]|$)/i.test(base)) return true;
  return false;
}

export function safeRelativePath(value, field = "path") {
  if (typeof value !== "string" || value.length === 0) {
    throw new PolicyError("invalid_path", `${field} must be a non-empty relative path.`);
  }
  if (path.isAbsolute(value)) {
    throw new PolicyError("absolute_path_rejected", `${field} must be relative to the repository or worktree.`);
  }
  const normalized = path.normalize(value);
  if (normalized === ".." || normalized.startsWith(`..${path.sep}`) || normalized.includes(`${path.sep}.${path.sep}`)) {
    throw new PolicyError("path_traversal_rejected", `${field} escapes its configured repository root.`);
  }
  if (isSensitivePath(normalized)) {
    throw new PolicyError("sensitive_path_rejected", `${field} names a credential, secret, identity, or private-key path.`);
  }
  return normalized;
}

export function validateRepositoryRoot(repositoryRoot, { env = process.env, cwd = process.cwd() } = {}) {
  if (typeof repositoryRoot !== "string" || !path.isAbsolute(repositoryRoot)) {
    throw new PolicyError("repository_root_invalid", "repositoryRoot must be an absolute path.");
  }
  let realRoot;
  try {
    realRoot = fs.realpathSync(repositoryRoot);
  } catch {
    throw new PolicyError("repository_inaccessible", "repositoryRoot does not exist or cannot be resolved.");
  }
  if (!fs.statSync(realRoot).isDirectory()) {
    throw new PolicyError("repository_inaccessible", "repositoryRoot is not a directory.");
  }
  const roots = configuredWorkspaceRoots(env, cwd).map((root) => {
    try { return fs.realpathSync(root); } catch { return null; }
  }).filter(Boolean);
  if (!roots.some((root) => within(root, realRoot))) {
    throw new PolicyError("repository_outside_workspace", "repositoryRoot is outside the configured workspace roots.", "Set CODEX_DEEPSEEK_WORKSPACE_ROOTS to an explicit trusted root.");
  }
  return realRoot;
}

export function resolveScopedPath(root, relativePath, field = "scope path") {
  const safe = safeRelativePath(relativePath, field);
  const resolved = path.resolve(root, safe);
  if (!within(root, resolved)) {
    throw new PolicyError("path_traversal_rejected", `${field} escapes its configured root.`);
  }
  if (isSensitivePath(safe)) {
    throw new PolicyError("sensitive_path_rejected", `${field} is sensitive and cannot be delegated.`);
  }
  let stat;
  try { stat = fs.lstatSync(resolved); } catch {
    throw new PolicyError("scope_path_missing", `${field} does not exist: ${relativePath}`);
  }
  if (stat.isSymbolicLink()) {
    throw new PolicyError("symlink_path_rejected", `${field} is a symlink; symlinked scope paths are not accepted.`);
  }
  return resolved;
}

export function validateWorktreePath(repositoryRoot, worktreePath) {
  if (typeof worktreePath !== "string" || !path.isAbsolute(worktreePath)) {
    throw new PolicyError("worktree_required", "Implementation mode requires an absolute worktreePath.");
  }
  let realRepositoryRoot;
  try { realRepositoryRoot = fs.realpathSync(repositoryRoot); } catch { realRepositoryRoot = path.resolve(repositoryRoot); }
  let realWorktree;
  try { realWorktree = fs.realpathSync(worktreePath); } catch {
    throw new PolicyError("worktree_invalid", "worktreePath does not exist or cannot be resolved.");
  }
  if (!fs.statSync(realWorktree).isDirectory()) {
    throw new PolicyError("worktree_invalid", "worktreePath is not a directory.");
  }
  if (realWorktree === realRepositoryRoot || within(realRepositoryRoot, realWorktree) || within(realWorktree, realRepositoryRoot)) {
    throw new PolicyError("worktree_not_isolated", "worktreePath must be a separate sibling or disposable copy, not the primary working tree.");
  }
  return realWorktree;
}

export function providerAcknowledged(env = process.env) {
  return env.CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK === "1";
}

export function writeDelegationEnabled(env = process.env) {
  return env.CODEX_DEEPSEEK_WRITE_DELEGATION === "1";
}

export function providerConfigured(env = process.env, homeDirectory = os.homedir(), provider = "deepseek") {
  const envKey = `${String(provider).toUpperCase().replaceAll(/[^A-Z0-9]/g, "_")}_API_KEY`;
  if (typeof env[envKey] === "string" && env[envKey].length > 0) return true;
  if (provider === "deepseek" && typeof env.DEEPSEEK_API_KEY === "string" && env.DEEPSEEK_API_KEY.length > 0) return true;
  const authPath = path.join(env.PI_CODING_AGENT_DIR ?? path.join(homeDirectory, ".pi", "agent"), "auth.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(authPath, "utf8"));
    return Boolean(parsed && typeof parsed === "object" && Object.prototype.hasOwnProperty.call(parsed, provider));
  } catch {
    return false;
  }
}

export function prepareScopedWorkspace(sourceRoot, includePaths, excludePaths, destination, limits = {}) {
  const maxFiles = limits.maxFiles ?? DEFAULT_MAX_FILES;
  const maxBytes = limits.maxBytes ?? DEFAULT_MAX_SCOPE_BYTES;
  const excludes = new Set((excludePaths ?? []).map((entry) => safeRelativePath(entry, "excludePaths entry")));
  fs.mkdirSync(destination, { recursive: true });
  let files = 0;
  let bytes = 0;
  const copied = [];

  const copyEntry = (source, relative) => {
    if (excludes.has(relative)) return;
    if (isSensitivePath(relative)) return;
    const stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) throw new PolicyError("symlink_path_rejected", `Refusing symlink inside delegated scope: ${relative}`);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(source)) copyEntry(path.join(source, name), path.join(relative, name));
      return;
    }
    if (!stat.isFile()) return;
    files += 1;
    bytes += stat.size;
    if (files > maxFiles || bytes > maxBytes) {
      throw new PolicyError("scope_limit_exceeded", "The selected delegation scope exceeds the file or byte limit.");
    }
    const target = path.join(destination, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    copied.push(relative);
  };

  for (const relative of includePaths) {
    const source = resolveScopedPath(sourceRoot, relative, "includePaths entry");
    copyEntry(source, safeRelativePath(relative, "includePaths entry"));
  }
  return { files, bytes, copied };
}
