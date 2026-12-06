import { Browser, Page } from "playwright";
import { FetchError, FetchedPage, FetchOptions } from "../types/index.js";
import { describeError, failedFetch } from "../utils/fetchResult.js";
import { validateUrlProtocol } from "../utils/urlValidator.js";
import { BrowserService } from "./browserService.js";
import { fetchHttp } from "./httpFetch.js";
import { WebContentProcessor } from "./webContentProcessor.js";

const MAX_BROWSER_PAGES = 2;
const MAX_DIRECT_WORKERS = 4;
let browserInUse = false;

export const fetchModeInput = {
  type: "string",
  enum: ["auto", "browser", "http"],
  description: "Auto uses direct HTTP for feeds and on browser resource failures. Browser runs JavaScript; HTTP fetches without Chromium.",
  default: "auto",
};

export function readFetchOptions(args: any): FetchOptions {
  const timeout = Number(args?.timeout);
  return {
    timeout: Number.isFinite(timeout) && timeout > 0 ? Math.min(timeout, 120000) : 30000,
    waitUntil: (args?.waitUntil || "load") as FetchOptions["waitUntil"],
    extractContent: args?.extractContent !== false,
    maxLength: Number(args?.maxLength) || 0,
    returnHtml: args?.returnHtml === true,
    returnText: args?.returnText === true,
    waitForNavigation: args?.waitForNavigation === true,
    navigationTimeout: Number(args?.navigationTimeout) || 10000,
    disableMedia: args?.disableMedia !== false,
    debug: args?.debug,
    fetchMode: args?.fetchMode === "browser" || args?.fetchMode === "http" ? args.fetchMode : "auto",
  };
}

function isFeed(url: string): boolean {
  const parsed = new URL(url);
  return /(?:^|\/)(?:rss|atom)(?:\/|$)|\.(?:rss|atom|xml)$/i.test(parsed.pathname)
    || /^(?:rss|atom|xml)$/i.test(parsed.searchParams.get("format") ?? "");
}

async function mapConcurrent<T, R>(
  items: T[], concurrency: number, process: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await process(items[index], index);
    }
  }));
  return results;
}

function failedBrowser(url: string, started: number, error: FetchError): FetchedPage {
  return {
    title: "Error",
    result: { ...failedFetch(url, started, error), transport: "browser" },
  };
}

async function fetchWithBrowser(urls: string[], options: FetchOptions, started: number): Promise<FetchedPage[]> {
  if (!urls.length) return [];
  if (browserInUse) {
    return urls.map(url => failedBrowser(url, started, {
      type: "RESOURCE_BUSY",
      message: "Chromium is already serving another fetch. Retry shortly or use fetchMode: http.",
    }));
  }
  browserInUse = true;
  const service = new BrowserService(options);
  let browser: Browser | null = null;
  try {
    browser = await service.createBrowser();
    const context = await service.createContext(browser);
    return await mapConcurrent(urls, MAX_BROWSER_PAGES, async (url) => {
      const remaining = Math.ceil(options.timeout - (performance.now() - started));
      if (remaining <= 0) return failedBrowser(url, started, { type: "TIMEOUT", message: "Browser fetch time budget expired." });
      const processor = new WebContentProcessor({ ...options, timeout: remaining }, "[Fetch]");
      let page: Page | null = null;
      try {
        page = await context.newPage();
        const fetched = await processor.processPageContent(page, url, started);
        fetched.result.transport = "browser";
        return fetched;
      } catch (error) {
        return failedBrowser(url, started, { type: "BROWSER_ERROR", message: describeError(error) });
      } finally {
        await service.cleanup(null, page);
      }
    });
  } catch (error) {
    return urls.map(url => failedBrowser(url, started, {
      type: "BROWSER_ERROR", message: describeError(error),
    }));
  } finally {
    await service.cleanup(browser, null);
    if (browser?.isConnected()) {
      browser.once("disconnected", () => { browserInUse = false; });
    } else {
      browserInUse = false;
    }
  }
}

export async function fetchTargets(urls: unknown[], options: FetchOptions, started: number): Promise<FetchedPage[]> {
  const results = new Array<FetchedPage>(urls.length);
  const direct: { url: string; index: number }[] = [];
  const browser: typeof direct = [];
  const auto = options.fetchMode !== "http" && options.fetchMode !== "browser";
  urls.forEach((input, index) => {
    try {
      if (typeof input !== "string") throw new Error("URL must be a string");
      const url = validateUrlProtocol(input);
      const queue = options.fetchMode === "http" || (auto && isFeed(url)) ? direct : browser;
      queue.push({ url, index });
    } catch (error) {
      results[index] = {
        title: "Error",
        result: failedFetch(typeof input === "string" ? input : "", started, {
          type: "INVALID_URL", message: describeError(error),
        }),
      };
    }
  });

  const [fromBrowser] = await Promise.all([
    fetchWithBrowser(browser.map(item => item.url), options, started),
    mapConcurrent(direct, MAX_DIRECT_WORKERS, async ({ url, index }) => {
      results[index] = await fetchHttp(url, options, started);
    }),
  ]);
  await mapConcurrent(browser, MAX_DIRECT_WORKERS, async ({ url, index }, browserIndex) => {
    const fetched = fromBrowser[browserIndex];
    const failure = fetched.result.error;
    if (auto && (failure?.type === "BROWSER_ERROR" || failure?.type === "RESOURCE_BUSY")) {
      const fallback = await fetchHttp(url, options, started);
      fallback.result.fallback = failure;
      results[index] = fallback;
    } else {
      results[index] = fetched;
    }
  });
  return results;
}
