# Orchestration contract

Use this file to create the run ledger and worker handoffs. Keep artifacts under
`.codex/delegations/deepseek/<run-id>/` unless the repository requires another ignored location.

## Run ledger

```markdown
# Run
- Goal:
- Repository:
- Baseline branch and HEAD:
- Baseline dirty state:
- External-provider consent:
- Write-delegation consent:
- Exact model: deepseek-v4-pro
- Maximum subtasks: 6
- Maximum rounds per subtask: 3
- Run-level verification:

## Stop conditions
- PASS: every required subtask passes independent Codex verification and run-level checks pass.
- STOP: exact model or consent is missing.
- STOP: sensitive data, destructive action, production access, or an unresolved user decision enters scope.
- STOP: any subtask exhausts its round budget or cannot be independently verified.
- STOP: repository state changes unexpectedly or safe isolation cannot be maintained.

## Subtasks
| ID | Objective | Scope | Depends on | Mode | Acceptance checks | Round | Status | Artifact |
|---|---|---|---|---|---|---:|---|---|
```

## Initial worker handoff

```markdown
# Objective
Complete subtask <ID>: <one concrete outcome>.

# Repository context
- Working directory:
- Relevant files or modules:
- Current behavior:
- Desired behavior:

# Scope
Inspect or modify only:
- <exact scope>

Do not touch:
- unrelated files;
- generated files or lockfiles unless explicitly required;
- credentials, environment files, or personal data.

# Constraints
- Preserve:
- Forbidden: commit, push, merge, deploy, publish, production access, permission changes,
  secret operations, destructive commands, or scope expansion.
- This is worker round <N> of <MAX>.

# Acceptance checks
1. <objective condition>
2. <objective condition>

# Allowed verification
- <exact narrow commands>

# Deliverable
Return exactly:
1. Summary
2. Evidence with repository-relative paths, symbols, and practical line references
3. Findings or changes
4. Commands run and observed results
5. Risks and unresolved assumptions
6. Files touched
```

## Correction handoff

```markdown
# Correction objective
Correct subtask <ID>, round <N> of <MAX>. Do not redo accepted work.

# Prior worker artifact
- <absolute result path>

# Codex verification verdict
- Status: REVISE
- Passed checks:
- Failed checks:
- Exact observed evidence:

# Required correction
- <smallest bounded correction>

# Preserved scope and constraints
- <repeat exact scope>
- Do not broaden scope or weaken acceptance checks.

# Acceptance checks
1. <unchanged objective condition>

# Deliverable
Return the standard evidence headings and explicitly map each correction to a failed check.
```

## Verification verdict

```markdown
# Verdict for <ID>, round <N>
- Status: PASS | REVISE | REJECT | BLOCKED
- Worker result:
- Worker metadata:
- Files inspected by Codex:
- Diff inspected:
- Commands rerun by Codex:
- Acceptance check 1: PASS | FAIL — <observed evidence>
- Acceptance check 2: PASS | FAIL — <observed evidence>
- Accepted contribution:
- Rejected contribution:
- Correction required:
- Next action or stop condition:
```

## Failure rules

- Empty or missing worker output is `REJECT`, never implied success.
- A timeout, non-zero exit, unavailable model, or auth failure stops that invocation and remains in
  the receipt.
- A worker edit outside scope is rejected in full unless the accepted portion can be reproduced
  safely by Codex.
- Test output reported only by a worker is a claim. Codex must rerun the relevant check.
- If verification cost exceeds the value of delegation, stop the delegation lane and complete the
  task directly with Codex when the user's constraints allow it.
