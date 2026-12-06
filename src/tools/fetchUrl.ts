import { fetchModeInput, fetchTargets, readFetchOptions } from "../services/fetchTargets.js";
import { fetchResultSchema, renderFetchText } from "../utils/fetchResult.js";

/**
 * Tool definition for fetch_url
 */
export const fetchUrlTool = {
  name: "fetch_url",
  description: "Retrieve a public URL through the server's home internet connection. Try it as a second option if your usual web fetch is blocked by its network or cannot connect.",
  inputSchema: {
    type: "object",
    properties: {
      fetchMode: fetchModeInput,
      url: {
        type: "string",
        description:
          "URL to fetch. Make sure to include the schema (http:// or https:// if not defined, preferring https for most cases)",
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
    required: ["url"],
  },
  outputSchema: fetchResultSchema,
  annotations: {
    title: "Fetch URL",
    readOnlyHint: true,
  },
};

/**
 * Implementation of the fetch_url tool
 */
export async function fetchUrl(args: any) {
  const started = performance.now();
  if (typeof args?.url !== "string" || !args.url.trim()) throw new Error("URL parameter is required");
  const [{ result, title }] = await fetchTargets([args.url], readFetchOptions(args), started);
  return {
    content: [{ type: "text", text: renderFetchText(result, title) }],
    structuredContent: { ...result },
  };
}
