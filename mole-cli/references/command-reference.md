# Mole CLI command reference

This reference records the command surface inspected from Homebrew Mole 1.49.2 on 2026-08-04. Re-run `mo --help` and the relevant subcommand help before relying on a flag after an upgrade.

## Discovery

```bash
command -v mo
mo --version
mo --help
mo COMMAND --help
```

`mo` is the primary daily command. `mole` is the underlying binary and is used explicitly by the completion flow. Both report the installed Mole version.

## Read-only or review-first commands

| Command | Use |
| --- | --- |
| `mo status --json` | One-shot machine-readable CPU, memory, disk, power, network, and process health snapshot. |
| `mo status --json --watch` | Stream newline-delimited status data; stop deliberately rather than leaving a monitor running. |
| `mo analyze --json PATH` | Machine-readable disk analysis for a path. By default external volumes under `/Volumes` are skipped unless explicitly targeted. |
| `mo history --json --limit N` | Export recent local cleanup/deletion activity; `N` is 1–200. |
| `mo uninstall --list` | Show installed apps and the exact names accepted by `mo uninstall`. |
| `mo clean --dry-run` | Preview cache, log, temp, and already-uninstalled-app cleanup. |
| `mo uninstall --dry-run APP_NAME` | Preview removal of an installed app and its related files. |
| `mo optimize --dry-run` | Preview supported maintenance actions. |
| `mo purge --dry-run` | Preview project build-artifact cleanup. |
| `mo installer --dry-run` | Preview installer-file cleanup. |
| `mo remove --dry-run` | Preview removing Mole from the system. |
| `mole completion --dry-run` | Preview shell-completion edits. |
| `mo touchid enable --dry-run` | Preview sudo configuration changes for Touch ID. |

Dry-run output can still create local preview/log metadata. “No file changes” means no target cleanup, not necessarily no bookkeeping.

## Mutating commands

```text
mo clean [--external PATH] [--whitelist]
mo uninstall APP_NAME... [--permanent]
mo optimize [--whitelist]
mo purge [--paths] [--include-empty]
mo installer
mo touchid enable|disable
mo update [--force|--nightly]
mo remove
```

Use the dry-run equivalent first. `--permanent` bypasses the macOS Trash and is an irreversible escalation; do not use it by default. `mo touchid`, `mo update`, and `mo remove` alter configuration or the installed tool rather than merely reclaiming space.

## Local evidence

Mole records operations in:

```text
~/Library/Logs/mole/operations.log
```

Use `mo history --json` as the primary post-operation receipt. If the log or history is unavailable, report that verification limitation instead of inferring success from the process exit code alone. Never include unrelated personal paths or secrets in a handoff.
