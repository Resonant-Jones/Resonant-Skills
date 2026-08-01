---
name: deepseek-orchestrator
description: Split non-trivial software-engineering work into bounded DeepSeek V4 Pro assignments executed through the Pi coding-agent harness, while Codex remains the sole planner, verifier, integrator, and loop controller. Use when the user asks Codex to delegate to DeepSeek or Pi workers instead of native Codex subagents, to cross-check and correct delegated results, or to iterate delegated subtasks until explicit acceptance and stop conditions are met.
---

# DeepSeek Orchestrator

Keep Codex in control. Treat every DeepSeek response or patch as an untrusted candidate contribution.
Do not invoke native Codex subagents while this skill is active. Do not silently fall back to them if
Pi fails.

Read `references/orchestration-contract.md` before planning a run. Use
`scripts/run_deepseek_worker.sh` for every worker invocation so the exact provider and model are
checked before repository context is transmitted.

## Establish the run contract

1. Inspect the repository, current branch, dirty state, instructions, and relevant tests.
2. Restate the goal and propose a subtask ledger. Give every subtask:
   - stable ID and concrete objective;
   - dependencies and exact file or module scope;
   - delegation mode: `analysis`, `review`, `test`, or `implementation`;
   - forbidden actions;
   - objective acceptance checks and Codex verification commands;
   - maximum correction rounds.
3. Declare global stop conditions before invoking a worker. Default to:
   - success only when Codex independently verifies every acceptance check;
   - at most 3 worker rounds per subtask;
   - at most 6 subtasks per run unless the user approves more;
   - stop immediately on missing exact model, missing consent, sensitive context, scope ambiguity,
     destructive requirements, a required user decision, or unverifiable output.
4. Show the ledger when decomposition materially affects scope. For a straightforward request, state
   it compactly and proceed.

Do not delegate tasks that contain credentials, private keys, `.env` content, regulated data, or
identity-bearing personal data. Do not delegate production access, deploys, releases, commits,
pushes, merges, secret rotation, permission changes, destructive operations, or consequential user
decisions.

## Establish provider consent

Disclose that selected prompts and repository content will leave the local machine and be processed
by DeepSeek through Pi. Obtain explicit consent for the repository before the first real invocation.
The user's direct request to use DeepSeek for the current repository counts when it is unambiguous.

Require the caller environment to contain:

```bash
CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1
```

Never set this acknowledgement silently. For `implementation` mode, also require explicit
write-delegation consent and:

```bash
CODEX_DEEPSEEK_WRITE_DELEGATION=1
```

## Prepare safe execution

Run strict preflight:

```bash
bash {baseDir}/scripts/run_deepseek_worker.sh --check
```

Require Pi's registry to contain the exact `deepseek-v4-pro` model. Do not accept a fallback model.
If preflight fails, read `references/setup.md`, stop the delegation lane, preserve the error, and
either continue directly with Codex when allowed or report the blocker. Do not claim that a worker
ran.

Use read-only modes by default. Run write-capable implementation work only in a dedicated git
worktree or disposable copy, one disjoint worktree per writing worker. Never let multiple workers
edit the same checkout.

## Run the verification loop

For each ready subtask:

1. Construct a complete handoff from the contract template. Include the objective, exact scope,
   constraints, allowed verification, deliverable, acceptance checks, and current round number.
2. Invoke one ephemeral worker:

```bash
CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1 \
  bash {baseDir}/scripts/run_deepseek_worker.sh \
  --mode analysis \
  --cwd "$PWD" \
  --task-file /absolute/path/to/handoff.md
```

3. Save the result and metadata paths in the run ledger.
4. Independently inspect every cited file, claim, command result, and change. For write work, inspect
   the entire diff, run `git diff --check`, and rerun the narrow tests under Codex control.
5. Record a verdict:
   - `PASS`: all acceptance checks have independent Codex evidence;
   - `REVISE`: the result is usable but one or more named checks fail;
   - `REJECT`: the result is out of scope, unsafe, unverifiable, or based on invented evidence;
   - `BLOCKED`: progress requires external state or a user decision.
6. On `REVISE`, write a correction handoff containing the prior result path, Codex's exact observed
   failures, preserved constraints, and the smallest requested correction. Invoke a fresh ephemeral
   worker and increment the round.
7. On `REJECT`, discard the candidate contribution. Retry only if a narrower prompt can safely fix
   the failure within the remaining round budget.

DeepSeek does not judge its own completion. Worker confidence, prose, reported tests, and a clean
diff are not stop evidence. Only Codex-observed acceptance checks can close a subtask.

Parallelize only independent read-only subtasks or disjoint isolated worktrees. Respect repository
and tool limits. Preserve deterministic ledger ordering even if workers finish out of order.

## Stop and integrate

Stop successfully only when every required subtask is `PASS` and the integrated result passes the
run-level checks. Stop unsuccessfully when any declared limit or fail-closed condition is reached.
Never loop indefinitely or relax acceptance criteria to manufacture success.

Apply only accepted changes to the intended checkout. Codex owns conflict resolution, integration,
final testing, and the user-facing summary.

Report:

- subtask IDs, worker modes, exact model, rounds, and artifact paths;
- accepted, rejected, and corrected contributions;
- Codex verification commands and observed results;
- changed files and remaining uncertainty;
- the precise stop condition that ended the run.
