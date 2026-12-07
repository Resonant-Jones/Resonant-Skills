import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { PiRpcAdapter } from "../server/pi-adapter.mjs";

function fakeChild({ stdout = "", stderr = "", code = 0, close = true } = {}) {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  setImmediate(() => {
    if (stdout) child.stdout.emit("data", stdout);
    if (stderr) child.stderr.emit("data", stderr);
    if (close) child.emit("close", code);
  });
  return child;
}

test("inventory preserves provider/model identity and status", async () => {
  const adapter = new PiRpcAdapter({ spawnImpl: () => fakeChild({ stdout: "provider model context\nopenai gpt-4.1 1M\n" }) });
  const result = await adapter.listModels({ provider: "openai" });
  assert.equal(result.status, "available");
  assert.deepEqual(result.models, [{ provider: "openai", model: "gpt-4.1" }]);
});

test("inventory surfaces settings-lock EPERM remediation", async () => {
  const adapter = new PiRpcAdapter({ spawnImpl: () => fakeChild({ stderr: "EPERM: operation not permitted creating settings lock", code: 1 }) });
  const result = await adapter.listModels({ provider: "custom" });
  assert.equal(result.status, "unavailable");
  assert.match(result.stderr, /EPERM/);
  assert.match(result.remediation, /PI_CODING_AGENT_DIR/);
});

test("inventory timeout remains distinct from empty inventory", async () => {
  const adapter = new PiRpcAdapter({ spawnImpl: () => fakeChild({ close: false }) });
  const result = await adapter.listModels({ provider: "custom", timeoutMs: 5 });
  assert.equal(result.status, "timed_out");
  assert.equal(result.models.length, 0);
});
