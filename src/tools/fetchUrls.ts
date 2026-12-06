import { fetchModeInput, fetchTargets, readFetchOptions } from "../services/fetchTargets.js";
import { fetchResultSchema, renderFetchText } from "../utils/fetchResult.js";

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
  description: "Retrieve multiple public URLs through the server's home internet connection. Try it as a second option if your usual web fetch is blocked by its network or cannot connect.",
  inputSchema: {
    type: "object",
    properties: {
      fetchMode: fetchModeInput,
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
  if (!Array.isArray(args?.urls) || !args.urls.length) {
    throw new Error("URLs parameter is required and must be a non-empty array");
  }
  const pages = await fetchTargets(args.urls, readFetchOptions(args), started);
  const text = pages.map(({ result, title }, index) =>
    `[webpage ${index + 1} begin]\n${escapePageBoundaryMarkers(renderFetchText(result, title))}\n[webpage ${index + 1} end]`,
  ).join("\n\n");
  return {
    content: [{ type: "text", text }],
    structuredContent: { results: pages.map(({ result }) => result) },
  };
}
