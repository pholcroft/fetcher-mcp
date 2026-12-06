import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

it("supports two independent HTTP sessions and keeps the second after the first closes", async () => {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));

  const worker = spawn(process.execPath, [
    "build/index.js", "--transport=http", "--host=127.0.0.1", `--port=${port}`,
  ], { stdio: "ignore", env: { ...process.env, FETCHER_MCP_ENABLE_BROWSER_INSTALL: "false" } });
  const endpoint = `http://127.0.0.1:${port}`;
  const clients = [];
  try {
    for (let i = 0; ; i++) {
      if (worker.exitCode !== null || i === 50) throw new Error("Fetcher did not start");
      if (await fetch(endpoint).then(response => response.ok, () => false)) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    for (let i = 0; i < 2; i++) {
      const transport = new StreamableHTTPClientTransport(new URL(endpoint + "/mcp"));
      const client = new Client({ name: `session-fixture-${i}`, version: "1" });
      clients.push({ client, transport });
      await client.connect(transport);
    }
    assert.ok(clients[0].transport.sessionId);
    assert.notEqual(clients[0].transport.sessionId, clients[1].transport.sessionId);
    for (const { client } of clients) {
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map(tool => tool.name), ["fetch_url", "fetch_urls"]);
      assert.ok(tools.every(tool => tool.outputSchema));
    }
    await clients[0].transport.terminateSession();
    assert.ok((await clients[1].client.listTools()).tools.some(tool => tool.name === "fetch_url"));
  } finally {
    await Promise.allSettled(clients.map(({ client }) => client.close()));
    worker.kill();
  }
});
