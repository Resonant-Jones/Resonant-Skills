import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PolicyError, prepareScopedWorkspace, resolveScopedPath, validateRepositoryRoot, validateWorktreePath } from "../server/security.mjs";

function roots() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-deepseek-security-"));
  const repo = path.join(root, "repo");
  fs.mkdirSync(repo, { recursive: true });
  fs.writeFileSync(path.join(repo, "safe.txt"), "safe\n");
  fs.writeFileSync(path.join(repo, ".env"), "SECRET=do-not-send\n");
  return { root, repo };
}

test("rejects repository roots outside configured workspace roots", () => {
  const f = roots();
  assert.throws(() => validateRepositoryRoot(f.repo, { env: { CODEX_DEEPSEEK_WORKSPACE_ROOTS: path.join(os.tmpdir(), "not-this-root") }, cwd: f.root }), (error) => error.code === "repository_outside_workspace");
});

test("rejects traversal and sensitive paths", () => {
  const f = roots();
  assert.throws(() => resolveScopedPath(f.repo, "../outside"), (error) => error.code === "path_traversal_rejected");
  assert.throws(() => resolveScopedPath(f.repo, ".env"), (error) => error.code === "sensitive_path_rejected");
  assert.throws(() => resolveScopedPath(f.repo, "missing.ts"), (error) => error.code === "scope_path_missing");
});

test("rejects symlink escapes", () => {
  const f = roots();
  const outside = path.join(f.root, "outside.txt");
  fs.writeFileSync(outside, "outside\n");
  fs.symlinkSync(outside, path.join(f.repo, "link.txt"));
  assert.throws(() => resolveScopedPath(f.repo, "link.txt"), (error) => error.code === "symlink_path_rejected");
  assert.throws(() => prepareScopedWorkspace(f.repo, ["link.txt"], [], path.join(f.root, "stage")), (error) => error.code === "symlink_path_rejected");
});

test("requires a physically separate implementation worktree", () => {
  const f = roots();
  const sibling = path.join(f.root, "worktree");
  fs.mkdirSync(sibling);
  assert.equal(validateWorktreePath(f.repo, sibling), fs.realpathSync(sibling));
  assert.throws(() => validateWorktreePath(f.repo, f.repo), (error) => error.code === "worktree_not_isolated");
});

test("scoped copy excludes sensitive descendants and preserves allowed files", () => {
  const f = roots();
  fs.mkdirSync(path.join(f.repo, "src"));
  fs.writeFileSync(path.join(f.repo, "src", "code.ts"), "export {}\n");
  fs.writeFileSync(path.join(f.repo, "src", ".env.local"), "SECRET=x\n");
  const destination = path.join(f.root, "stage");
  const result = prepareScopedWorkspace(f.repo, ["src"], [], destination);
  assert.deepEqual(result.copied, ["src/code.ts"]);
  assert.equal(fs.existsSync(path.join(destination, "src", ".env.local")), false);
});
