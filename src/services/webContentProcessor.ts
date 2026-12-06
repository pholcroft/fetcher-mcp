import { STATUS_CODES } from "node:http";
import { JSDOM, VirtualConsole } from "jsdom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";
// @ts-ignore
import { gfm } from "turndown-plugin-gfm";
import { errors, Page, Response } from "playwright";
import { FetchError, FetchOptions, FetchResult } from "../types/index.js";
import { describeError, emptyFetchResult } from "../utils/fetchResult.js";
import { logger } from "../utils/logger.js";

function browserUnavailable(detail: string): boolean {
  return /Target (?:crashed|page, context or browser has been closed)|ERR_INSUFFICIENT_RESOURCES|out of memory/i.test(detail);
}

function navigationError(error: unknown): FetchError {
  const detail = describeError(error);
  let type: FetchError["type"] = "NAVIGATION_ERROR";
  if (error instanceof errors.TimeoutError) type = "TIMEOUT";
  else if (browserUnavailable(detail)) type = "BROWSER_ERROR";
  else if (detail.includes("ERR_HTTP_RESPONSE_CODE_FAILURE")) type = "HTTP_ERROR";
  else if (detail.includes("ERR_TOO_MANY_REDIRECTS")) type = "REDIRECT_LOOP";
  else if (/ERR_(?:NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|DNS_)/.test(detail)) type = "DNS_ERROR";
  else if (/ERR_(?:CERT_|SSL_|TLS_)/.test(detail)) type = "TLS_ERROR";
  else if (/ERR_(?:CONNECTION_|ADDRESS_UNREACHABLE|INTERNET_DISCONNECTED|NETWORK_|EMPTY_RESPONSE)/.test(detail)) {
    type = "CONNECTION_ERROR";
  }
  return { type, message: `Failed to navigate: ${detail}` };
}

export class WebContentProcessor {
  constructor(private readonly options: FetchOptions, private readonly logPrefix = "") {}

  async processPageContent(
    page: Page, requestedUrl: string, started = performance.now(),
  ): Promise<{ result: FetchResult; title: string }> {
    const result = emptyFetchResult(requestedUrl);
    let title = "Error";
    let response: Response | null = null;
    let latest: Response | null = null;
    const recordResponse = (candidate: Response) => {
      // A document response can be available even if the page load times out.
      if (candidate.request().isNavigationRequest() &&
          candidate.frame() === page.mainFrame() &&
          !(candidate.status() >= 300 && candidate.status() < 400 &&
            candidate.headers()["location"])) {
        latest = candidate;
      }
    };
    page.on("response", recordResponse);
    try {
      page.setDefaultTimeout(this.options.timeout);
      try {
        response = await page.goto(requestedUrl, {
          timeout: this.options.timeout,
          waitUntil: this.options.waitUntil,
        });
      } catch (error) {
        result.error = navigationError(error);
        response = latest;
      }

      if (response && this.options.waitForNavigation && !result.error) {
        try {
          response = await page.waitForNavigation({
            timeout: this.options.navigationTimeout,
            waitUntil: this.options.waitUntil,
          }) ?? response;
        } catch (error) {
          if (!(error instanceof errors.TimeoutError)) {
            result.error = navigationError(error);
          }
        }
      }

      const landed = page.url();
      const pageIsHttp = landed.startsWith("https://") || landed.startsWith("http://");
      result.finalUrl = pageIsHttp ? landed : response?.url() ?? null;
      if (!response) {
        result.error ??= { type: "NO_HTTP_RESPONSE", message: "Navigation returned no HTTP response." };
        return { result, title };
      }

      const status = response.status();
      result.statusCode = status;
      result.statusText = response.statusText() || STATUS_CODES[status] || "";
      result.contentType = response.headers()["content-type"] ?? null;
      if (!response.ok() && (!result.error || result.error.type === "HTTP_ERROR")) {
        result.error = {
          type: "HTTP_ERROR",
          message: `HTTP ${status} ${result.statusText}`.trimEnd(),
        };
      }

      try {
        if (pageIsHttp) {
          const pageTitle = await page.title();
          result.content = this.options.returnText
            ? this.truncate(await page.innerText("body"))
            : this.processContent(await page.content(), landed, this.options.extractContent && response.ok());
          title = pageTitle || (result.error ? "Error" : "Untitled");
        }
        // Preserve error bodies even when Chromium cannot render a readable document.
        if (!response.ok() && !result.content.trim()) {
          result.content = this.truncate(await response.text());
        }
      } catch (error) {
        if (!response.ok()) {
          result.content = this.truncate(await response.text().catch(() => ""));
        }
        const detail = describeError(error);
        result.error ??= {
          type: browserUnavailable(detail) ? "BROWSER_ERROR" : "CONTENT_ERROR",
          message: `Failed to retrieve web page content: ${detail}`,
        };
      }
      result.success = response.ok() && !result.error;
      return { result, title };
    } finally {
      page.off("response", recordResponse);
      result.durationMs = Math.round(performance.now() - started);
    }
  }

  private processContent(html: string, url: string, extract: boolean, document?: Document): string {
    let contentToProcess = html;

    // Extract main content if needed
    if (extract) {
      logger.info(`${this.logPrefix} Extracting main content`);
      const dom = document ? undefined : new JSDOM(html, { url, virtualConsole: new VirtualConsole() });
      let article;
      try {
        article = new Readability(document ?? dom!.window.document).parse();
      } finally {
        dom?.window.close();
      }

      if (!article?.content) {
        logger.warn(
          `${this.logPrefix} Could not extract main content, will use full HTML`
        );
      } else {
        contentToProcess = article.content;
        logger.info(
          `${this.logPrefix} Successfully extracted main content, length: ${contentToProcess.length}`
        );
      }
    }

    // Convert to markdown if needed
    let processedContent = contentToProcess;
    if (!this.options.returnHtml) {
      logger.info(`${this.logPrefix} Converting to Markdown`);
      const turndownService = new TurndownService();
      turndownService.use(gfm);  // Enable GFM table support
      processedContent = turndownService.turndown(contentToProcess);
      logger.info(
        `${this.logPrefix} Successfully converted to Markdown, length: ${processedContent.length}`
      );
    }

    return this.truncate(processedContent);
  }

  formatHttpContent(raw: string, url: string, contentType: string | null, success: boolean): { content: string; title: string } {
    if (!/^(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType ?? "")) {
      return { content: this.truncate(raw), title: success ? "HTTP response" : "Error" };
    }
    const dom = new JSDOM(raw, { url, virtualConsole: new VirtualConsole() });
    try {
      const { document } = dom.window;
      return {
        title: document.title || (success ? "Untitled" : "Error"),
        content: this.options.returnText
          ? this.truncate(document.body.textContent ?? "")
          : this.processContent(raw, url, success && this.options.extractContent, document),
      };
    } finally {
      dom.window.close();
    }
  }

  private truncate(content: string): string {
    const maxLength = this.options.maxLength;
    return maxLength > 0 ? content.substring(0, maxLength) : content;
  }
}
