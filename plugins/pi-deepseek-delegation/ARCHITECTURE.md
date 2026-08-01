# Architecture decision record

## Decision

Use Pi RPC mode as the plugin's primary integration (`integrationMode: "rpc"`). The MCP server launches the pinned `@earendil-works/pi-coding-agent@0.82.1` `rpc-entry` module with Node's own executable and communicates over JSONL.

## Why RPC

The Pi project documents the SDK as the preferred path for a Node application, but RPC gives this security boundary a separate child process, bounded lifetime, explicit timeout handling, and a small adapter surface. The plugin does not need to embed Pi's session state or customize Pi extensions. RPC therefore reduces coupling while preserving the documented headless protocol.

The older `@mariozechner/pi-coding-agent` package remains available as a legacy npm line, but the current Pi project publishes the maintained line under `@earendil-works/pi-coding-agent`. The exact version is pinned in `package.json`; changing it is an intentional dependency update. The selected package is `@earendil-works/pi-coding-agent@0.82.1`, installed from the npm registry, with provenance `https://github.com/earendil-works/pi.git` (`packages/coding-agent`) and the package's MIT license. The plugin itself remains Apache-2.0 under the repository license.

## Rejected alternatives

- **SDK:** viable, but would place the agent in the MCP server process and make cancellation and dependency failures harder to isolate.
- **JSON/print mode:** useful for one-shot output, but it does not provide the same explicit lifecycle and settled-run events needed to distinguish timeout, process failure, and empty output.
- **Global CLI:** rejected because it makes the plugin depend on ambient `PATH` state and an independently managed Pi installation.

## Trust boundaries

- Codex/MCP caller: supplies the bounded contract and explicit consent state.
- Plugin server: validates paths, consent, mode, isolation, output limits, and receipt creation.
- Scoped disposable workspace: the only filesystem view presented to Pi.
- Pi/DeepSeek: untrusted external worker; output is data and is never executed automatically.

The plugin is read-only by default. Implementation mode requires both external-provider acknowledgement and write delegation acknowledgement, plus an isolated worktree or disposable copy.
