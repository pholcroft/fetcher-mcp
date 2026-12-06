import { Browser, Page } from "playwright";
import { WebContentProcessor } from "../services/webContentProcessor.js";
import { BrowserService } from "../services/browserService.js";
import { FetchOptions } from "../types/index.js";
import { describeError, failedFetch, fetchResultSchema, renderFetchText } from "../utils/fetchResult.js";
import { logger } from "../utils/logger.js";
import { validateUrlProtocol } from "../utils/urlValidator.js";

function escapePageBoundaryMarkers(content: string): string {
  return content.replace(/\[webpage\s+\d+\s+(?:begin|end)\]/gi, (marker) =>
    marker.replace("[", "&#91;").replace("]", "&#93;"),
  );
}

/**
 * Tool definition for fetch_urls
 */
export const fetchUrlsTool = {
  name: "fetch_urls",
  description: "Retrieve web page content from multiple specified URLs",
  inputSchema: {
    type: "object",
    properties: {
      urls: {
        type: "array",
        items: {
          type: "string",
        },
        description: "Array of URLs to fetch",
      },
      timeout: {
        type: "number",
        description:
          "Page loading timeout in milliseconds, default is 30000 (30 seconds)",
      },
      waitUntil: {
        type: "string",
        description:
          "Specifies when navigation is considered complete, options: 'load', 'domcontentloaded', 'networkidle', 'commit', default is 'load'",
      },
      extractContent: {
        type: "boolean",
        description:
          "Whether to intelligently extract the main content, default is true",
      },
      maxLength: {
        type: "number",
        description:
          "Maximum length of returned content (in characters), default is no limit",
      },
      returnHtml: {
        type: "boolean",
        description:
          "Whether to return HTML content instead of Markdown, default is false",
      },
      returnText: {
        type: "boolean",
        description:
          "Whether to return plain text (innerText) instead of Markdown. Skips content extraction and conversion entirely, returning only the visible text on the page. Default is false",
      },
      waitForNavigation: {
        type: "boolean",
        description:
          "Whether to wait for an additional page navigation after the initial response, default is false",
      },
      navigationTimeout: {
        type: "number",
        description:
          "Maximum time to wait for additional navigation in milliseconds, default is 10000 (10 seconds)",
      },
      disableMedia: {
        type: "boolean",
        description:
          "Whether to disable media resources (images, stylesheets, fonts, media), default is true",
      },
      debug: {
        type: "boolean",
        description:
          "Whether to enable debug mode (showing browser window), overrides the --debug command line flag if specified",
      },
    },
    required: ["urls"],
  },
  outputSchema: {
    type: "object" as const,
    properties: { results: { type: "array", items: fetchResultSchema } },
    required: ["results"],
  },
  annotations: {
    title: "Fetch URLs",
    readOnlyHint: true,
  },
};

/**
 * Implementation of the fetch_urls tool
 */
export async function fetchUrls(args: any) {
  const started = performance.now();
  const urls: unknown[] = args?.urls;
  if (!urls || !Array.isArray(urls) || urls.length === 0) {
    throw new Error("URLs parameter is required and must be a non-empty array");
  }

  const options: FetchOptions = {
    timeout: Number(args?.timeout) || 30000,
    waitUntil: String(args?.waitUntil || "load") as
      | "load"
      | "domcontentloaded"
      | "networkidle"
      | "commit",
    extractContent: args?.extractContent !== false,
    maxLength: Number(args?.maxLength) || 0,
    returnHtml: args?.returnHtml === true,
    returnText: args?.returnText === true,
    waitForNavigation: args?.waitForNavigation === true,
    navigationTimeout: Number(args?.navigationTimeout) || 10000,
    disableMedia: args?.disableMedia !== false,
    debug: args?.debug,
  };

  // Create browser service
  const browserService = new BrowserService(options);

  if (browserService.isInDebugMode()) {
    logger.debug(`Debug mode enabled for URLs: ${urls.join(", ")}`);
  }

  let browser: Browser | null = null;
  try {
    browser = await browserService.createBrowser();
    const context = await browserService.createContext(browser);
    const processor = new WebContentProcessor(options, "[FetchURLs]");

    const results = await Promise.all(
      urls.map(async (url) => {
        let requestedUrl: string;
        try {
          if (typeof url !== "string") throw new Error("URL must be a string");
          requestedUrl = validateUrlProtocol(url);
        } catch (error) {
          return {
            title: "Error",
            result: failedFetch(typeof url === "string" ? url : "", started, {
              type: "INVALID_URL", message: describeError(error),
            }),
          };
        }

        let page: Page | null = null;
        try {
          page = await context.newPage();
          return await processor.processPageContent(page, requestedUrl, started);
        } catch (error) {
          return {
            title: "Error",
            result: failedFetch(requestedUrl, started, {
              type: "FETCH_ERROR", message: describeError(error),
            }),
          };
        } finally {
          await browserService.cleanup(null, page);
        }
      }),
    );

    const combinedResults = results
      .map(
        ({ result, title }, i) =>
          `[webpage ${i + 1} begin]\n${escapePageBoundaryMarkers(renderFetchText(result, title))}\n[webpage ${i + 1} end]`,
      )
      .join("\n\n");

    return {
      content: [{ type: "text", text: combinedResults }],
      structuredContent: { results: results.map(({ result }) => result) },
    };
  } finally {
    await browserService.cleanup(browser, null);
    if (browserService.isInDebugMode()) {
      logger.debug(`Browser kept open for debugging. URLs: ${urls.join(", ")}`);
    }
  }
}
