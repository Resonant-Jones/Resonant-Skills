# Pi and DeepSeek setup

Use this guide when `pi_preflight` reports a missing dependency, provider, model, consent acknowledgement, or workspace root.

## Install the private plugin locally

From the plugin root:

```bash
npm install
python3 /Users/resonant_jones/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py .
npm test
```

The package pins `@earendil-works/pi-coding-agent@0.82.1`, `@modelcontextprotocol/sdk@1.30.0`, and `zod@4.4.3`. The plugin resolves Pi's `rpc-entry` from its own dependency tree using Node's executable. It does not require or install a global `pi` command.

The current Pi project publishes the maintained package under `@earendil-works/pi-coding-agent`. Older installations may use `@mariozechner/pi-coding-agent`; that is a legacy package line and is not the plugin dependency. Update the pinned version intentionally and rerun the fake-adapter tests before any live call.

For Codex local installation, point a local marketplace entry at `./plugins/pi-deepseek-delegation` from the repository marketplace root, or copy the plugin directory into the personal plugin directory described by the current Codex plugin documentation. Restart Codex or start a new task after changing MCP descriptors.

## Configure the trust boundary

Set the workspace roots explicitly. Use a path-separated list on macOS/Linux:

```bash
export CODEX_DEEPSEEK_WORKSPACE_ROOTS="/absolute/path/to/trusted/workspace"
```

Receipts and raw artifacts default to `~/.codex/delegations/pi-deepseek-delegation`. Override that location when desired:

```bash
export CODEX_DEEPSEEK_ARTIFACT_ROOT="/absolute/path/to/private/artifacts"
```

The plugin checks for DeepSeek configuration without returning secret values. Either provide `DEEPSEEK_API_KEY` in the process environment or configure Pi auth outside the repository:

```bash
export DEEPSEEK_API_KEY="<set outside the repository>"
```

Before a real delegation, after the user has consented to the external provider:

```bash
export CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1
```

For an explicitly authorized implementation delegation only:

```bash
export CODEX_DEEPSEEK_WRITE_DELEGATION=1
```

Neither acknowledgement is set by the plugin.

## Model selection

`pi_preflight` discovers exact provider/model rows through the plugin-local Pi runtime. Set an exact provider and model only when inventory is available:

```bash
export PI_PROVIDER="deepseek"
export PI_MODEL="deepseek-v4-pro"
```

If no model is explicitly selected, the plugin uses the first exact model returned for the selected provider. When inventory is unavailable, an explicitly supplied model may still be attempted and Pi remains the final authority. No model is silently substituted.

## Receipts and failures

Every policy rejection and attempted delegation writes a structured JSON receipt when the artifact directory is writable. Successful and failed worker output is stored separately as redacted Markdown and stderr summary. Statuses remain distinguishable: `completed`, `failed`, `rejected`, and `timed_out`.

Pi and DeepSeek output is never executed automatically. A completed receipt does not establish correctness, authorization, browser state, inference quality, or end-to-end proof.

## Fallback shell script

The bundled `scripts/pi_deepseek_delegate.sh` remains for local debugging and compatibility with an existing Pi CLI installation. It is not the primary plugin path. It uses `pi` from `PATH`, so its preflight must pass before use:

```bash
bash skills/pi-deepseek-delegation/scripts/pi_deepseek_delegate.sh --check
```

Do not use the fallback to bypass the MCP server's scope and worktree policy.
