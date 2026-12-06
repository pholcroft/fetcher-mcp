import { FetchError, FetchResult } from "../types/index.js";

const errorSchema = {
  type: "object",
  properties: { type: { type: "string" }, message: { type: "string" } },
  required: ["type", "message"],
};

export const fetchResultSchema = {
  type: "object" as const,
  properties: {
    requestedUrl: { type: "string" },
    finalUrl: { type: ["string", "null"] },
    statusCode: { type: ["integer", "null"] },
    statusText: { type: ["string", "null"] },
    success: { type: "boolean" },
    contentType: { type: ["string", "null"] },
    durationMs: { type: "integer", minimum: 0 },
    content: { type: "string" },
    error: errorSchema,
    transport: { type: "string", enum: ["browser", "http"] },
    fallback: errorSchema,
  },
  required: [
    "requestedUrl", "finalUrl", "statusCode", "statusText", "success",
    "contentType", "durationMs", "content",
  ],
};

export function emptyFetchResult(requestedUrl: string): FetchResult {
  return {
    requestedUrl,
    finalUrl: null,
    statusCode: null,
    statusText: null,
    success: false,
    contentType: null,
    durationMs: 0,
    content: "",
  };
}

export function describeError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split(/\r?\n/, 1)[0];
}

export function failedFetch(requestedUrl: string, started: number, error: FetchError): FetchResult {
  return { ...emptyFetchResult(requestedUrl), durationMs: Math.round(performance.now() - started), error };
}

export function renderFetchText(result: FetchResult, title: string): string {
  const url = result.finalUrl ?? result.requestedUrl;
  const error = result.error
    ? `<error>${result.error.message.replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</error>`
    : "";
  const fallback = result.fallback ? `Direct HTTP fallback: ${result.fallback.message}` : "";
  const body = [error, fallback, result.content].filter(Boolean).join("\n\n");
  return `Title: ${title}\nURL: ${url}\nContent:\n\n${body}`;
}
