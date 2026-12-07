# Pi DeepSeek Delegation

Private, tool-only Codex plugin for bounded DeepSeek engineering delegation through a plugin-local Pi runtime.

## What is included

- `skills/pi-deepseek-delegation/`: the existing governance skill, preserved and updated to make MCP the primary path.
- `server/`: the stdio MCP server, RPC adapter, path/secret/worktree policy, scoped workspace copier, and receipt store.
- `.mcp.json` and `.codex-plugin/plugin.json`: current plugin package wiring.
- `tests/`: deterministic fake-adapter coverage that does not require DeepSeek credentials.
- `ARCHITECTURE.md`: the RPC decision and trust boundaries.

## Local verification

Requires Node.js 22.19 or newer.

```bash
npm install
npm test
python3 /Users/chriscastillo/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py .
```

Pi is pinned as `@earendil-works/pi-coding-agent@0.82.1` from the npm registry. Its upstream provenance is `https://github.com/earendil-works/pi.git` at `packages/coding-agent`, and its package license is MIT; this plugin is Apache-2.0 under the repository license.

Run the MCP server locally with:

```bash
CODEX_DEEPSEEK_WORKSPACE_ROOTS="/absolute/path/to/trusted/workspace" npm start
```

The server uses stdio because the plugin's `.mcp.json` launches it as a local MCP process. No widget or public HTTP endpoint is required for this private engineering workflow.

## Runtime configuration

Set `CODEX_DEEPSEEK_WORKSPACE_ROOTS` to an explicit path-separated allowlist. Set `CODEX_DEEPSEEK_ARTIFACT_ROOT` to override the default private receipt directory at `~/.codex/delegations/pi-deepseek-delegation`.

Provider authentication is read from `DEEPSEEK_API_KEY` or Pi's existing auth store. The plugin never returns authentication contents. Before any real external call, obtain consent and set `CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1`. Implementation mode additionally requires explicit authorization through `CODEX_DEEPSEEK_WRITE_DELEGATION=1` and an isolated `worktreePath`.

`PI_PROVIDER` and `PI_MODEL` are optional defaults. The server discovers exact provider/model rows through the pinned Pi runtime and does not invent or silently substitute a model. `pi_delegate` accepts `provider`, `model`, and an explicit ordered `fallbackModels` list.

## Tool surface

### `pi_preflight`

Read-only readiness check. Reports plugin/Pi versions, the RPC mode, exact provider/model inventory, inventory status and remediation, provider configuration as a boolean, workspace access, consent state, write state, and remediation errors. It does not transmit repository content. A settings-lock `EPERM` is reported as inventory infrastructure failure with guidance to use an operator-owned writable `PI_CODING_AGENT_DIR` outside the repository.

### `pi_delegate`

Runs one bounded `analysis`, `review`, `test`, or `implementation` request. Inputs require an absolute repository root, objective, relative allowlisted scope, constraints, expected deliverable, and verification plan. The server refuses sensitive paths, traversal, symlink escapes, arbitrary commands/environment maps, invalid models, missing consent, unisolated implementation paths, oversized scopes, timeouts, and empty/nonzero worker results. Explicit fallback candidates are attempted only after a failed or timed-out run; every attempt and failure is recorded in the receipt.

Only a disposable scoped copy is presented to Pi. Raw output is stored as a redacted artifact and the returned receipt points to both the result and receipt files. DeepSeek output is untrusted and must be independently verified by Codex.

## Installation

For a repo-local marketplace, add this plugin under `./plugins/pi-deepseek-delegation` and include a marketplace entry with `source.path: "./plugins/pi-deepseek-delegation"`, `policy.installation: "AVAILABLE"`, `policy.authentication: "ON_INSTALL"`, and a category. Restart Codex or start a new task after installation or MCP descriptor changes.

For a personal local install, copy this plugin directory to the personal plugin directory used by the current Codex plugin documentation and point the personal marketplace entry at that directory. Do not publish this private plugin or share credentials through it.

## Migration from the former skill

Previously, the skill assumed a globally installed `pi` executable and its shell wrapper was the primary path. Now the MCP server is primary, Pi is pinned as a local npm dependency, and the wrapper remains only as a documented fallback. The governance model is unchanged: Codex supervises, external-provider consent is explicit, read-only is the default, implementation requires isolation and authorization, Pi cannot commit/push/merge/deploy, and every attempt produces a receipt when the artifact store is writable.
