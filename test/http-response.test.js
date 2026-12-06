import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, it } from "node:test";
import { BrowserService } from "../build/services/browserService.js";
import { WebContentProcessor } from "../build/services/webContentProcessor.js";
import { fetchUrl } from "../build/tools/fetchUrl.js";
import { fetchUrls } from "../build/tools/fetchUrls.js";

let base;
const previous = process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS;
const fixture = createServer((req, res) => {
  switch (req.url) {
    case "/redirect":
      return res.writeHead(302, { Location: "/page" }).end();
    case "/loop":
      return res.writeHead(302, { Location: "/loop" }).end();
    case "/waiting":
      return;
    case "/headers":
      return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(req.headers));
  }
  const status = Number(req.url.slice(1)) || 200;
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<html><title>Fixture</title><body><h1>Response ${status}</h1><p>Body for ${status}.</p></body></html>`);
});

before(async () => {
  process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS = "true";
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${fixture.address().port}`;
});

after(async () => {
  if (previous === undefined) delete process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS;
  else process.env.FETCHER_MCP_ALLOW_PRIVATE_IPS = previous;
  await new Promise(resolve => fixture.close(resolve));
});

it("reports the final URL, status and body for a redirect", async () => {
  const output = await fetchUrl({ url: base + "/redirect", returnText: true });
  const result = output.structuredContent;
  assert.equal(result.requestedUrl, base + "/redirect");
  assert.equal(result.finalUrl, base + "/page");
  assert.equal(result.statusCode, 200);
  assert.equal(result.statusText, "OK");
  assert.equal(result.contentType, "text/html; charset=utf-8");
  assert.equal(result.success, true);
  assert.ok(!result.error);
  assert.ok(result.durationMs >= 0);
  assert.match(result.content, /Body for 200/);
  assert.ok(output.content[0].text.includes(`URL: ${base}/page`));
});

it("keeps HTTP error bodies and successful results in the original batch order", async () => {
  const paths = ["/404", "/page", "/403", "/500", "/loop"];
  const output = await fetchUrls({ urls: paths.map(path => base + path), returnHtml: true });
  const results = output.structuredContent.results;
  assert.deepEqual(results.map(result => result.statusCode), [404, 200, 403, 500, null]);
  assert.deepEqual(results.map(result => result.success), [false, true, false, false, false]);
  for (const index of [0, 2, 3]) {
    const result = results[index];
    assert.equal(result.error.type, "HTTP_ERROR");
    assert.match(result.error.message, new RegExp(`HTTP ${result.statusCode}`));
    assert.match(result.content, new RegExp(`<p>Body for ${result.statusCode}\\.</p>`));
  }
  assert.equal(results[4].error.type, "REDIRECT_LOOP");
  assert.match(output.content[0].text, /\[webpage 1 begin\][\s\S]*HTTP 404[\s\S]*Body for 404[\s\S]*\[webpage 1 end\]/);
});

it("reports a navigation timeout and isolates a rejected URL within a batch", async () => {
  const output = await fetchUrls({
    urls: [base + "/waiting", "file:///not-fetched", base + "/page"],
    timeout: 500,
    returnText: true,
  });
  const [slow, invalid, good] = output.structuredContent.results;
  assert.equal(slow.error.type, "TIMEOUT");
  assert.equal(slow.statusCode, null);
  assert.equal(invalid.error.type, "INVALID_URL");
  assert.equal(good.success, true);
  assert.match(good.content, /Body for 200/);
});

it("classifies transport failures and navigation without an HTTP response", async () => {
  const processor = new WebContentProcessor({ timeout: 500, waitUntil: "load" });
  const cases = [
    ["net::ERR_NAME_NOT_RESOLVED", "DNS_ERROR"],
    ["net::ERR_CERT_AUTHORITY_INVALID", "TLS_ERROR"],
    ["net::ERR_CONNECTION_REFUSED", "CONNECTION_ERROR"],
    [null, "NO_HTTP_RESPONSE"],
  ];
  for (const [message, type] of cases) {
    const metadata = (await processor.processPageContent({
      setDefaultTimeout() {},
      on() {},
      off() {},
      url: () => "about:blank",
      async goto() {
        if (message) throw new Error(message);
        return null;
      },
    }, base)).result;
    assert.equal(metadata.success, false);
    assert.equal(metadata.statusCode, null);
    assert.equal(metadata.error.type, type);
  }
});

it("reports an HTTP error when headed Chromium rejects an empty error document", async () => {
  const processor = new WebContentProcessor({ timeout: 500, waitUntil: "load" });
  const url = base + "/404";
  const mainFrame = {};
  let listener;
  const response = {
    request: () => ({ isNavigationRequest: () => true }),
    frame: () => mainFrame,
    status: () => 404,
    statusText: () => "Not Found",
    ok: () => false,
    headers: () => ({ "content-type": "text/html" }),
    url: () => url,
    async text() { return ""; },
  };
  const { result } = await processor.processPageContent({
    setDefaultTimeout() {},
    on(_event, handler) { listener = handler; },
    off() {},
    mainFrame: () => mainFrame,
    url: () => "about:blank",
    async goto() {
      listener(response);
      throw new Error("net::ERR_HTTP_RESPONSE_CODE_FAILURE");
    },
  }, url);
  assert.equal(result.statusCode, 404);
  assert.equal(result.finalUrl, url);
  assert.deepEqual(result.error, { type: "HTTP_ERROR", message: "HTTP 404 Not Found" });
});

it("uses Chromium's native identity and the configured locale and timezone", async () => {
  const locale = process.env.BROWSER_LOCALE;
  const timezone = process.env.BROWSER_TIMEZONE;
  process.env.BROWSER_LOCALE = "en-GB";
  process.env.BROWSER_TIMEZONE = "Europe/London";
  const service = new BrowserService({ debug: false, disableMedia: false });
  const browser = await service.createBrowser();
  try {
    const context = await service.createContext(browser);
    const page = await context.newPage();
    const response = await page.goto(base + "/headers");
    const headers = await response.json();
    const info = await page.evaluate(() => ({
      ua: navigator.userAgent,
      platform: navigator.platform,
      brands: navigator.userAgentData?.brands,
      language: navigator.language,
      languages: Array.from(navigator.languages),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }));
    const nativePage = await browser.newPage();
    const native = await nativePage.evaluate(() => ({
      ua: navigator.userAgent, platform: navigator.platform,
    }));
    assert.equal(headers["user-agent"], native.ua);
    assert.equal(info.ua, native.ua);
    assert.equal(info.platform, native.platform);
    const major = browser.version().split(".")[0];
    assert.match(info.ua, new RegExp(`Chrome/${major}\\.`));
    if (info.brands) assert.equal(info.brands.find(brand => brand.brand === "Chromium")?.version, major);
    if (headers["sec-ch-ua"]) assert.match(headers["sec-ch-ua"], new RegExp(`"Chromium";v="${major}"`));
    assert.equal(info.language, "en-GB");
    assert.equal(info.languages[0], "en-GB");
    assert.match(headers["accept-language"], /^en-GB\b/);
    assert.equal(info.timezone, "Europe/London");

    process.env.BROWSER_LOCALE = "en-IE";
    process.env.BROWSER_TIMEZONE = "Europe/Dublin";
    const alternate = await (await service.createContext(browser)).newPage();
    assert.deepEqual(await alternate.evaluate(() => [
      navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone,
    ]), ["en-IE", "Europe/Dublin"]);
  } finally {
    await browser.close();
    if (locale === undefined) delete process.env.BROWSER_LOCALE;
    else process.env.BROWSER_LOCALE = locale;
    if (timezone === undefined) delete process.env.BROWSER_TIMEZONE;
    else process.env.BROWSER_TIMEZONE = timezone;
  }
});
