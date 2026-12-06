import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, it } from "node:test";
import { BrowserService } from "../build/services/browserService.js";
import { fetchUrl } from "../build/tools/fetchUrl.js";
import { fetchUrls } from "../build/tools/fetchUrls.js";

let base;
const previous = process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS;
const server = createServer((request, response) => {
  if (request.url === "/wait") return;
  if (request.url === "/large") return response.writeHead(200, { "Content-Type": "text/plain" }).end("x".repeat(2 * 1024 * 1024 + 1));
  if (request.url === "/unsafe") return response.writeHead(302, { Location: "file:///not-fetched" }).end();
  if (request.url === "/redirect") return response.writeHead(302, { Location: "/feed.xml" }).end();
  if (request.url === "/feed.xml") {
    return response.writeHead(200, { "Content-Type": "application/rss+xml" })
      .end("<rss><channel><title>Local feed</title></channel></rss>");
  }
  response.writeHead(request.url === "/missing" ? 404 : 200, { "Content-Type": "text/html" });
  response.end("<html><title>Local page</title><body>Useful body</body></html>");
});

before(async () => {
  process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS = "true";
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (previous === undefined) delete process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS;
  else process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS = previous;
  await new Promise(resolve => server.close(resolve));
});

it("fetches feeds and explicit HTTP requests without starting Chromium", async (t) => {
  const launch = t.mock.method(BrowserService.prototype, "createBrowser", async () => {
    throw new Error("Chromium should not start");
  });
  const result = (await fetchUrl({ url: base + "/feed.xml" })).structuredContent;
  assert.equal(result.transport, "http");
  assert.equal(result.statusCode, 200);
  assert.match(result.content, /<rss>/);
  const output = await fetchUrls({
    urls: [base + "/redirect", base + "/missing", base + "/unsafe"],
    fetchMode: "http",
  });
  const [redirected, missing, unsafe] = output.structuredContent.results;
  assert.equal(redirected.finalUrl, base + "/feed.xml");
  assert.equal(missing.error.type, "HTTP_ERROR");
  assert.equal(missing.statusCode, 404);
  assert.match(missing.content, /Useful body/);
  assert.equal(unsafe.error.type, "INVALID_URL");
  assert.equal(launch.mock.callCount(), 0);
});

it("reports a browser launch exception and can fall back to HTTP", async (t) => {
  t.mock.method(BrowserService.prototype, "createBrowser", async () => {
    throw new Error("Chromium process could not allocate memory");
  });
  const output = await fetchUrl({ url: base + "/page", fetchMode: "browser" });
  assert.equal(output.structuredContent.error.type, "BROWSER_ERROR");
  assert.match(output.content[0].text, /could not allocate memory/);
  const batch = (await fetchUrls({ urls: [base + "/page", base + "/missing"] })).structuredContent.results;
  assert.equal(batch[0].statusCode, 200);
  assert.equal(batch[0].transport, "http");
  assert.match(batch[0].fallback.message, /could not allocate memory/);
  assert.equal(batch[1].statusCode, 404);
});

it("rejects another browser-only job immediately when the browser slot is in use", async (t) => {
  let started;
  const pending = new Promise(resolve => { started = resolve; });
  let release;
  const blocker = new Promise(resolve => { release = resolve; });
  t.mock.method(BrowserService.prototype, "createBrowser", async () => {
    started();
    await blocker;
    throw new Error("fixture browser exited");
  });
  const first = fetchUrl({ url: base + "/page", fetchMode: "browser" }).catch(error => error);
  await pending;
  try {
    const second = await Promise.race([
      fetchUrl({ url: base + "/page", fetchMode: "browser" }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Second job blocked")), 250)),
    ]);
    assert.equal(second.structuredContent.error.type, "RESOURCE_BUSY");
  } finally {
    release();
    await first;
  }
});

it("bounds direct HTTP time and body size while preserving received status", async () => {
  const slow = (await fetchUrl({ url: base + "/wait", fetchMode: "http", timeout: 100 })).structuredContent;
  assert.equal(slow.error.type, "TIMEOUT");
  const large = (await fetchUrl({ url: base + "/large", fetchMode: "http" })).structuredContent;
  assert.equal(large.statusCode, 200);
  assert.equal(large.success, false);
  assert.match(large.error.message, /2 MiB/);
});
