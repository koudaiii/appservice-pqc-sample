import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import test from "node:test";

test("server script serves the verification page from outside the repository", { timeout: 10000 }, async t => {
  const server = spawn(fileURLToPath(new URL("../script/server", import.meta.url)), [], {
    cwd: tmpdir(), env: { ...process.env, PORT: "0", PYTHONUNBUFFERED: "1" },
  });
  const output = createInterface({ input: server.stdout });
  const stopped = new Promise(resolve => server.once("close", resolve));
  t.after(async () => { server.kill(); await stopped; output.close(); });
  const [line] = await Promise.race([
    once(output, "line"),
    once(server, "exit").then(([code]) => { throw new Error(`Server exited before startup: ${code}`); }),
  ]);
  const origin = line.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  assert.ok(origin, "server must announce its loopback listening address");
  const response = await fetch(`${origin}/simulator.html`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<title>App Service PQC Verification Method<\/title>/);
  const module = await fetch(`${origin}/assets/simulator.mjs`);
  assert.equal(module.status, 200);
});
