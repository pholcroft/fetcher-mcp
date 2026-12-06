export interface FetchOptions {
    timeout: number;
    waitUntil: 'load' | 'domcontentloaded' | 'networkidle' | 'commit';
    extractContent: boolean;
    maxLength: number;
    returnHtml: boolean;
    returnText: boolean;
    waitForNavigation: boolean;
    navigationTimeout: number;
    disableMedia: boolean;
    debug?: boolean;
    fetchMode?: "auto" | "browser" | "http";
  }
  
export interface FetchError {
  type: "HTTP_ERROR" | "TIMEOUT" | "DNS_ERROR" | "TLS_ERROR" | "CONNECTION_ERROR"
    | "REDIRECT_LOOP" | "NO_HTTP_RESPONSE" | "NAVIGATION_ERROR" | "CONTENT_ERROR"
    | "INVALID_URL" | "FETCH_ERROR" | "BROWSER_ERROR" | "RESOURCE_BUSY";
  message: string;
}

export interface FetchResult {
  requestedUrl: string;
  finalUrl: string | null;
  statusCode: number | null;
  statusText: string | null;
  success: boolean;
  contentType: string | null;
  durationMs: number;
  content: string;
  error?: FetchError;
  transport?: "browser" | "http";
  fallback?: FetchError;
}

export interface FetchedPage {
  result: FetchResult;
  title: string;
}
