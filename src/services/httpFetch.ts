import { lookup } from "node:dns/promises";
import { IncomingMessage, request as httpRequest, STATUS_CODES } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { FetchError, FetchedPage, FetchOptions } from "../types/index.js";
import { describeError, emptyFetchResult } from "../utils/fetchResult.js";
import { URLSecurityError, validateUrlProtocol } from "../utils/urlValidator.js";
import { WebContentProcessor } from "./webContentProcessor.js";

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_ACTIVE_REQUESTS = 8;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
let requestsInUse = 0;

function validateTarget(target: URL): void {
  validateUrlProtocol(target.href);
  if (target.username || target.password) {
    throw new URLSecurityError("Direct HTTP does not accept credentials in URLs.");
  }
}

async function requestPage(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  validateTarget(url);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(host);
  const addresses = literal ? [{ address: host }] : await lookup(host, { all: true });
  const valid = addresses.filter(({ address }) => {
    try {
      const hostname = isIP(address) === 6 ? `[${address}]` : address;
      validateUrlProtocol(`http://${hostname}/`);
      return true;
    } catch (error) {
      if (error instanceof URLSecurityError) return false;
      throw error;
    }
  });
  if (!valid.length) throw new URLSecurityError("The hostname resolved to blocked addresses.");
  signal.throwIfAborted();
  // Connect to the checked IP. Keep the original hostname for HTTP and TLS.
  const address = (valid.find(item => isIP(item.address) === 4) ?? valid[0]).address;
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    request(url, {
      hostname: address,
      servername: literal ? undefined : host,
      headers: { Host: url.host, "User-Agent": "FetcherMCP", "Accept-Encoding": "identity" },
      agent: false,
      signal,
    }, resolve).once("error", reject).end();
  });
}

function classify(error: unknown, signal: AbortSignal): FetchError {
  const detail = describeError(error);
  const code = (error as NodeJS.ErrnoException | undefined)?.code ?? "";
  if (signal.aborted) return { type: "TIMEOUT", message: "Direct HTTP request timed out." };
  if (error instanceof URLSecurityError) return { type: "INVALID_URL", message: detail };
  if (/^(ENOTFOUND|EAI_|ENODATA)/.test(code)) return { type: "DNS_ERROR", message: detail };
  if (/CERT|TLS|SSL/.test(code)) return { type: "TLS_ERROR", message: detail };
  if (/^(ECONN|EHOST|ENET|EPIPE|ERR_STREAM_PREMATURE_CLOSE)/.test(code)) {
    return { type: "CONNECTION_ERROR", message: detail };
  }
  return { type: "FETCH_ERROR", message: detail };
}

async function readBody(response: IncomingMessage): Promise<string> {
  const encoding = response.headers["content-encoding"] ?? "identity";
  if (encoding !== "identity") {
    response.destroy();
    throw new Error(`Direct HTTP received unsupported content encoding: ${encoding}.`);
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response) {
    length += chunk.length;
    if (length > MAX_BODY_BYTES) throw new Error("Direct HTTP response exceeded the 2 MiB body limit.");
    chunks.push(chunk);
  }
  const charset = /charset=\s*["']?([^;\s"']+)/i.exec(response.headers["content-type"] ?? "")?.[1];
  const body = Buffer.concat(chunks, length);
  if (charset) {
    try { return new TextDecoder(charset).decode(body); }
    catch { /* Unknown charset falls back to UTF-8. */ }
  }
  return body.toString("utf8");
}

export async function fetchHttp(url: string, options: FetchOptions, started: number): Promise<FetchedPage> {
  const result = { ...emptyFetchResult(url), transport: "http" as const };
  let title = "Error";
  if (requestsInUse >= MAX_ACTIVE_REQUESTS) {
    result.error = { type: "RESOURCE_BUSY", message: "Direct HTTP is at capacity. Retry shortly." };
    return { result, title };
  }
  requestsInUse++;
  const remaining = Math.ceil(options.timeout - (performance.now() - started));
  const signal = AbortSignal.timeout(Math.max(1, remaining));
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  try {
    let target = new URL(url);
    for (let redirects = 0; ; redirects++) {
      const response = await Promise.race([requestPage(target, signal), aborted]);
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if (location && redirectStatuses.has(status)) {
        response.destroy();
        if (redirects >= MAX_REDIRECTS) {
          result.error = { type: "REDIRECT_LOOP", message: "Direct HTTP exceeded five redirects." };
          break;
        }
        target = new URL(location, target);
        continue;
      }
      result.finalUrl = target.href;
      result.statusCode = status || null;
      result.statusText = response.statusMessage || STATUS_CODES[status] || null;
      result.contentType = response.headers["content-type"] ?? null;
      const ok = status >= 200 && status < 300;
      if (!ok) {
        result.error = { type: "HTTP_ERROR", message: `HTTP ${status} ${result.statusText ?? ""}`.trimEnd() };
      }
      const raw = await Promise.race([readBody(response), aborted]);
      const formatted = new WebContentProcessor(options)
        .formatHttpContent(raw, target.href, result.contentType, ok);
      result.content = formatted.content;
      title = formatted.title;
      result.success = ok;
      break;
    }
  } catch (error) {
    result.error ??= classify(error, signal);
  } finally {
    requestsInUse--;
    result.durationMs = Math.round(performance.now() - started);
  }
  return { result, title };
}
