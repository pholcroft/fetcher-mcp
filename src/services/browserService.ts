import { Browser, BrowserContext, Page, chromium } from "playwright";
import { logger } from "../utils/logger.js";
import { FetchOptions } from "../types/index.js";

/** Creates Chromium contexts using Playwright's native browser identification. */
export class BrowserService {
  private readonly debug: boolean;

  constructor(private readonly options: FetchOptions) {
    this.debug = options.debug ?? process.argv.includes("--debug");
  }

  public isInDebugMode(): boolean {
    return this.debug;
  }

  public async createBrowser(): Promise<Browser> {
    try {
      const headless = !this.debug && process.env.BROWSER_HEADLESS !== "false";
      return await chromium.launch({ headless, timeout: 10000 });
    } catch (error) {
      if (error instanceof Error && /executable doesn.t exist|browser not found/i.test(error.message)) {
        const missing = new Error(
          "Chromium is unavailable. Install it with npm run install-browser or the browser_install tool when enabled.",
          { cause: error },
        );
        missing.name = "BrowserNotInstalledError";
        throw missing;
      }
      throw error;
    }
  }

  public async createContext(browser: Browser): Promise<BrowserContext> {
    const context = await browser.newContext({
      locale: process.env.BROWSER_LOCALE || "en-GB",
      timezoneId: process.env.BROWSER_TIMEZONE || "Europe/London",
    });

    if (this.options.disableMedia) {
      await context.route("**/*", async (route) => {
        if (["image", "stylesheet", "font", "media"].includes(route.request().resourceType())) {
          await route.abort();
        } else {
          await route.continue();
        }
      });
    }

    return context;
  }

  public async cleanup(browser: Browser | null, page: Page | null): Promise<void> {
    if (this.debug) return;
    if (page) {
      await page.close().catch((error) => logger.error(`Failed to close page: ${error.message}`));
    }
    if (browser) {
      await browser.close().catch((error) => logger.error(`Failed to close browser: ${error.message}`));
    }
  }
}
