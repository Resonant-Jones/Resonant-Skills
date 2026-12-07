---
name: pi-deepseek-delegation
description: Delegate bounded software-engineering subtasks from Codex to DeepSeek through the plugin-local Pi MCP tools. Use for independent architecture analysis, focused review, narrow test work, or an isolated candidate implementation. Do not use for trivial tasks, destructive operations, secret-bearing context, or as a substitute for Codex's final verification and integration.
---

# Pi DeepSeek Delegation

This skill is the policy and orchestration layer for the `pi-deepseek-delegation` plugin. The executable boundary is the plugin MCP server, not a globally installed `pi` command.

Keep Codex as the supervising agent. DeepSeek output is an untrusted engineering contribution. Codex independently verifies every material claim, changed file, command, and test result before integration.

## Control flow

1. Inspect the task and repository state.
2. Decide whether delegation creates meaningful leverage.
3. Explain that the bounded prompt and selected repository paths will be sent to DeepSeek through Pi; obtain external-provider consent.
4. Call `pi_preflight` and stop if it is not ready.
5. Construct a bounded contract with exact paths, constraints, deliverable, and verification plan.
6. Call `pi_delegate` once.
7. Inspect the receipt and raw artifact path.
8. Independently inspect repository state, cited files, and the complete diff for implementation work.
9. Run Codex-controlled tests and `git diff --check` where applicable.
10. Accept, reproduce, or reject contributions and report the remaining uncertainty.

Calling an MCP tool is not verification. A receipt is evidence of what the plugin observed, not proof that the result is correct.

## Consent and defaults

Before a real delegation, require explicit user consent for selected content to leave the local machine for DeepSeek inference. The server enforces:

```text
CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1
```

Never set it automatically. Read-only operation is the default. Implementation additionally requires:

```text
CODEX_DEEPSEEK_WRITE_DELEGATION=1
```

Never set that variable automatically. Implementation also requires an isolated sibling worktree or disposable copy. The server stages only allowlisted files into a disposable scope before Pi starts.

## Decide whether to delegate

Delegate only when at least two are true:

- The subproblem is cleanly separable.
- An independent model perspective could expose blind spots.
- The result can be checked with diffs, tests, static checks, or file evidence.
- Delegation saves meaningful context or supports parallel review.
- The task is repetitive, such as test drafting or migration inventory.

Do not delegate credentials, `.env` files, private keys, regulated or identity-bearing data, production access, deployment, release, merge, push, permission changes, secret rotation, or unverified claims. Authentication, cryptography, authorization, billing, and destructive migrations are read-only review surfaces unless the user explicitly authorizes otherwise.

## Tool contracts

### `pi_preflight`

Call this before `pi_delegate`. It returns readiness, plugin and Pi versions, the RPC integration mode, provider/model discovery, consent state, workspace accessibility, write state, and non-secret remediation errors. It does not expose API keys or authentication files and does not send repository content.

### `pi_delegate`

Use one bounded request with:

- `mode`: `analysis`, `review`, `test`, or `implementation`.
- `repositoryRoot`: an absolute path under `CODEX_DEEPSEEK_WORKSPACE_ROOTS`.
- `objective`: one concrete outcome.
- `scope.includePaths`: one or more relative allowlisted files/directories.
- Optional `excludePaths` and `contextFiles`, also relative and non-sensitive.
- `constraints`: non-goals, forbidden actions, and interface requirements.
- `expectedDeliverable`: the exact requested output.
- `verificationPlan`: what Codex will rerun or inspect.
- Optional `provider`, exact `model`, ordered `fallbackModels`, bounded `timeoutSeconds`, and `worktreePath` for implementation. Fallbacks must be supplied explicitly and are attempted only after failed or timed-out runs.

The server rejects absolute/traversal paths, symlink escapes, known secret and identity paths, unavailable models, missing acknowledgements, unisolated implementation paths, oversized scopes, and invalid input. It accepts no shell command or arbitrary environment map from the caller.

## Mode boundaries

- **Analysis:** read-only repository mapping, architecture, or debugging hypotheses.
- **Review:** read-only review of a selected change or behavior.
- **Test:** narrow, non-destructive verification only.
- **Implementation:** only in an isolated worktree or disposable copy, with explicit write acknowledgement. Never ask Pi to commit, push, merge, deploy, publish, modify production, rotate secrets, change permissions, or handle credentials.

## Verify every return

Read the durable JSON receipt and raw Markdown artifact. Then:

- Check every cited path, symbol, and line reference.
- Inspect `git status` and the complete diff for implementation work.
- Re-run relevant tests under Codex control.
- Run `git diff --check` for changed files.
- Reject unrelated edits, invented APIs, weakened checks, unexplained dependencies, empty output, nonzero worker exits, and claims without evidence.

Report the delegated mode, selected model, receipt/artifact paths, accepted and rejected contributions, Codex verification commands, and remaining uncertainty. Never expose credentials, hidden reasoning, or raw secrets.

## Compatibility fallback

`scripts/pi_deepseek_delegate.sh` is retained as a local debugging utility and documented fallback for environments that have the current Pi CLI installed. It is not the plugin's primary execution path and does not change the MCP server's stricter path, consent, staging, timeout, or receipt enforcement.

Read `references/setup.md` for plugin installation and configuration. Read `references/delegation-contract.md` for complex handoffs.
