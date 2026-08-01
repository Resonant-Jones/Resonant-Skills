# Pi and DeepSeek setup

Use this only when strict preflight fails.

1. Verify Pi:

   ```bash
   pi --version
   ```

2. Authenticate without placing a key in a repository, prompt, script, or shell history. Either set
   `DEEPSEEK_API_KEY` through the user's secret-management practice or open `pi` interactively and
   use `/login` for DeepSeek.

3. Inspect the live registry:

   ```bash
   pi --list-models deepseek
   ```

   The plugin intentionally requires the exact `deepseek-v4-pro` entry. It does not fall back to
   Flash or another model. If the entry is absent, update or reconfigure Pi, then rerun strict
   preflight.

4. Record consent in the invoking environment only after the user agrees that selected prompts and
   repository content may be sent to DeepSeek:

   ```bash
   export CODEX_DEEPSEEK_EXTERNAL_PROVIDER_ACK=1
   ```

5. For implementation workers only, obtain separate explicit permission and scope the opt-in to the
   command or shell:

   ```bash
   export CODEX_DEEPSEEK_WRITE_DELEGATION=1
   ```

6. Rerun:

   ```bash
   bash scripts/run_deepseek_worker.sh --check
   ```

Do not work around a failed exact-model check by editing receipts, selecting an unrequested model,
or implying that a live worker ran.
