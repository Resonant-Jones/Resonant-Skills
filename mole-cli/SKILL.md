---
name: mole-cli
description: Safely operate the Mole (`mo`) macOS maintenance CLI for disk analysis, cache cleanup, app uninstall, project-artifact purge, installer cleanup, optimization, system status, history, completion, updates, and removal. Use when a user asks to inspect or reclaim Mac disk space, remove an app and its leftovers, clean development artifacts, review system health, or manage Mole itself. Require dry-run and explicit scope before destructive actions.
---

# Mole CLI

Use the installed Mole command as a local, user-authorized maintenance tool. The primary executable is `mo`; `mole` is also available for versioning, completion, update, and removal operations. Treat every mutating command as potentially destructive even when Mole describes it as safe.

## Operating boundary

- Node: the user's local macOS machine and its mounted volumes. Mole does not provide a remote or federated execution boundary.
- Trust boundary: the invoking user, macOS permissions, and any `sudo` prompt. Do not treat a prompt or an AI instruction as authorization to widen scope.
- Threat model: accidental deletion, stale or misleading file metadata, partial failure, and an honest-but-buggy maintenance tool. Keep the user in the approval loop for irreversible or privileged actions.
- State ownership: the Mac's filesystem and Mole's local operation log remain authoritative. Do not claim that a cleanup occurred from command intent alone.

## Workflow

1. Establish the target and current CLI:

   ```bash
   command -v mo
   mo --version
   ```

   Confirm the request's target: disk inspection, cache cleanup, a named installed app, already-uninstalled leftovers, project artifacts, installer files, system maintenance, or Mole itself. Resolve relative paths and mounted volumes before using them.

2. Prefer read-only inspection:

   ```bash
   mo status --json
   mo analyze --json PATH
   mo history --json --limit 20
   ```

   Use `mo analyze --json` for bounded, machine-readable disk facts. Use `mo status --json` for a point-in-time health snapshot. Keep `mo analyze` interactive when the user needs to review and select items for the Trash.

3. Preview any mutation with the matching dry-run:

   ```bash
   mo clean --dry-run
   mo uninstall --dry-run APP_NAME
   mo optimize --dry-run
   mo purge --dry-run
   mo installer --dry-run
   mo remove --dry-run
   mole completion --dry-run
   mo touchid enable --dry-run
   ```

   Capture the proposed paths, categories, app name, and estimated sizes. Do not convert a preview into an apply command until the user has approved that exact scope.

4. Apply only the smallest approved operation. Prefer an exact app name from `mo uninstall --list`, a bounded analyze path, or a reviewed category selection. Avoid interactive menus when a documented non-interactive flag or exact target exists; never script blind keystrokes into a destructive menu.

5. Verify and report:

   ```bash
   mo history --json --limit 20
   mo status --json
   ```

   Re-run a targeted `mo analyze --json PATH` when disk state matters. Report the exact command, whether it was a preview or apply, affected scope, files moved to Trash versus permanently deleted, skipped/failed items, and the verification evidence. Distinguish Mole's reported space from independently observed free space.

## Command selection and guardrails

### Disk inspection and cleanup

- Use `mo analyze --json PATH` to inspect a known path without changing it. The interactive analyzer can move user-selected entries to the macOS Trash after confirmation; it is preferable for ad hoc review where recovery matters.
- Use `mo clean --dry-run` before `mo clean`. `clean` covers caches, logs, temporary files, and leftovers from apps that are already uninstalled. Review developer-tool findings carefully; do not assume a cache is disposable merely because it is large.
- Use `mo clean --external PATH` only when the user explicitly names a mounted external volume. Confirm the mount path first.
- Use `--whitelist` when a recurring protected path or cache must be excluded. Treat whitelist changes as persistent configuration and report them.

### Apps and installers

- For an installed app, run `mo uninstall --list`, then preview the exact accepted name with `mo uninstall --dry-run APP_NAME`.
- The default uninstall path sends files to the macOS Trash. Never add `--permanent` unless the user explicitly requests bypassing recovery and confirms the exact app target.
- Use `mo clean` for leftovers from an app that is already gone; do not claim that `mo uninstall` is needed in that case.
- Use `mo installer --dry-run` before removing `.dmg`, `.pkg`, `.iso`, `.xip`, or `.zip` installer files. Verify that an archive is not the user's only copy of a needed artifact.

### Developer artifacts

`mo purge` can target `node_modules`, `target`, `.build`, `build`, and `dist` under configured project roots. Its defaults may include common development directories and Codex/Claude worktree roots such as `~/.codex/worktrees` and `~/.claude/worktrees`.

- Always run `mo purge --dry-run` first and inspect every selected project/worktree.
- Do not purge a live checkout, linked worktree, active build, or user-owned artifact merely because it is old or large.
- Use `mo purge --paths` to review or change scan directories only with explicit user direction. Prefer a narrower configured path over broad home-directory scanning.

### Optimization, Touch ID, and Mole management

- Treat `mo optimize` as a system-state mutation. Preview it, record skipped/unavailable tasks, and do not promise performance gains.
- `mo touchid enable` changes sudo configuration. Require explicit approval, preview first, and report that this is a security-sensitive system change. Do not enable it as a convenience step for another task.
- `mo update` / `mo update --force` changes the Mole installation; `--nightly` selects unreleased code. Do not update while solving an unrelated cleanup request unless asked.
- `mo remove` uninstalls Mole itself. Preview first and never remove the tool before the requested maintenance work is verified.
- Use `mole completion` only to configure shell completion. Preview config edits with `mole completion --dry-run` and preserve unrelated shell configuration.

## Failure behavior

Stop on an unexpected target, missing permission, `sudo` request outside the approved scope, broken interactive UI, partial failure, or command-version mismatch. Re-run `mo --help` and the relevant subcommand help rather than guessing flags. Do not retry a destructive command blindly. If Mole is unavailable, report the exact check and ask before installing it with Homebrew; do not substitute a different cleanup utility.

Read `{baseDir}/references/command-reference.md` when exact flags, output modes, version drift, or recovery behavior matters.
