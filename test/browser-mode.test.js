import assert from "node:assert/strict";
import { it } from "node:test";
import { chromium } from "playwright";
import { BrowserService } from "../build/services/browserService.js";

it("supports headed mode while still closing the browser after a fetch", async (t) => {
  const original = process.env.BROWSER_HEADLESS;
  t.after(() => {
    if (original === undefined) delete process.env.BROWSER_HEADLESS;
    else process.env.BROWSER_HEADLESS = original;
  });
  let closed = false;
  const browser = { close: async () => { closed = true; } };
  const launch = t.mock.method(chromium, "launch", async () => browser);
  const service = new BrowserService({ debug: false });

  delete process.env.BROWSER_HEADLESS;
  await service.createBrowser();
  assert.equal(launch.mock.calls[0].arguments[0].headless, true);

  process.env.BROWSER_HEADLESS = "false";
  const headed = await service.createBrowser();
  assert.equal(launch.mock.calls[1].arguments[0].headless, false);
  await service.cleanup(headed, null);
  assert.equal(closed, true);
});
