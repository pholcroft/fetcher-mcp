<div align="center">
  <img src="https://raw.githubusercontent.com/jae-jae/fetcher-mcp/refs/heads/main/icon.svg" width="100" height="100" alt="Fetcher MCP Icon" />
</div>

[中文](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=zh) |
[Deutsch](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=de) |
[Español](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=es) |
[français](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=fr) |
[日本語](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=ja) |
[한국어](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=ko) |
[Português](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=pt) |
[Русский](https://www.readme-i18n.com/jae-jae/fetcher-mcp?lang=ru)

# Fetcher MCP

MCP server for fetch web page content using Playwright headless browser.

> 🌟 **Recommended**: [OllaMan](https://ollaman.com/) - Powerful Ollama AI Model Manager.

## Sponsors

<a href="https://byteful.com/?utm_source=github&utm_medium=github-sponsor&utm_campaign=jaejae_github_sponsorships"><img src="byteful-banner.png" alt="Byteful — Ethical Residential, Mobile, ISP & Datacenter Proxies" width="100%"></a>

[Byteful](https://byteful.com/?utm_source=github&utm_medium=github-sponsor&utm_campaign=jaejae_github_sponsorships) supplies ethical residential, mobile, ISP, and datacenter proxies, plus scraping and AI automation tools.

Use code `JAEJAE`: 10% off residential proxies. [Get your proxies now →](https://byteful.com/?utm_source=github&utm_medium=github-sponsor&utm_campaign=jaejae_github_sponsorships)

## Advantages

- **JavaScript Support**: Unlike traditional web scrapers, Fetcher MCP uses Playwright to execute JavaScript, making it capable of handling dynamic web content and modern web applications.

- **Intelligent Content Extraction**: Built-in Readability algorithm automatically extracts the main content from web pages, removing ads, navigation, and other non-essential elements.

- **Flexible Output Format**: Supports both HTML and Markdown output formats, making it easy to integrate with various downstream applications.

- **Parallel Processing**: The `fetch_urls` tool enables concurrent fetching of multiple URLs, significantly improving efficiency for batch operations.
- **HTTP Results**: Reports the final URL, HTTP status, response type and timing. Batch responses keep successful results when another URL fails.

- **Resource Optimization**: Automatically blocks unnecessary resources (images, stylesheets, fonts, media) to reduce bandwidth usage and improve performance.

- **Robust Error Handling**: Comprehensive error handling and logging ensure reliable operation even when dealing with problematic web pages.

- **Configurable Parameters**: Fine-grained control over timeouts, content extraction, and output formatting to suit different use cases.

## Quick Start

Run directly with npx:

```bash
npx -y fetcher-mcp
```

First time setup - install the required browser by running the following command in your terminal:

```bash
npx playwright install chromium
```

### HTTP and SSE Transport

Use the `--transport=http` parameter to start both Streamable HTTP endpoint and SSE endpoint services simultaneously:

```bash
npx -y fetcher-mcp --log --transport=http --host=0.0.0.0 --port=3000
```

After startup, the server provides the following endpoints:

- `/mcp` - Streamable HTTP endpoint (modern MCP protocol)
- `/sse` - SSE endpoint (legacy MCP protocol)
- `/openapi.json` - OpenAPI 3.1 specification for the REST tool API (HTTP mode only)
- `POST /tools/{name}` - REST endpoint for each tool (`fetch_url`, `fetch_urls`, `browser_install`)

Clients can choose which method to connect based on their needs. Stdio mode does not serve the HTTP, SSE, or REST routes.

> **No authentication.** `/openapi.json` and `POST /tools/{name}` do not authenticate callers. That includes `browser_install`, which installs a browser on the host. Use these endpoints only on localhost or a trusted internal network. Do not expose them on an untrusted network (for example by binding `--host=0.0.0.0` where the port is reachable from outside that network).

### Debug Mode

Run with the `--debug` option to show the browser window for debugging:

```bash
npx -y fetcher-mcp --debug
```

### Browser settings

Chromium supplies its native user agent, platform and client hints. The context verifies TLS certificates and uses these settings.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `BROWSER_LOCALE` | `en-GB` | Browser locale and language preference |
| `BROWSER_TIMEZONE` | `Europe/London` | Browser JavaScript timezone |
| `BROWSER_HEADLESS` | `true` | Set to `false` to run regular Chromium in headed mode while still closing the browser after each fetch |
| `FETCHER_MCP_ENABLE_BROWSER_INSTALL` | `true` | Set to `false` to omit the runtime browser installer from MCP and REST |

Headed mode uses Chromium's native `Chrome/…` user-agent. It needs the full Chromium installation and a display. On a Linux server, run Fetcher under `xvfb-run` to provide a virtual display.

## Configuration MCP

Configure this MCP server in Claude Desktop:

On MacOS: `~/Library/Application Support/Claude/claude_desktop_config.json`

On Windows: `%APPDATA%/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "fetcher": {
      "command": "npx",
      "args": ["-y", "fetcher-mcp"]
    }
  }
}
```

## Docker Deployment

Build the image from this checkout with the included Compose file. It installs Chromium at build time and disables the runtime installer.

```bash
docker compose up --build -d
```

## Features

- `fetch_url` - Retrieve web page content from a specified URL

  - Uses Playwright headless browser to parse JavaScript
  - Supports intelligent extraction of main content and conversion to Markdown
  - Supports the following parameters:
    - `url`: The URL of the web page to fetch (required parameter)
    - `timeout`: Page loading timeout in milliseconds, default is 30000 (30 seconds)
    - `waitUntil`: Specifies when navigation is considered complete, options: 'load', 'domcontentloaded', 'networkidle', 'commit', default is 'load'
    - `extractContent`: Whether to intelligently extract the main content, default is true
    - `maxLength`: Maximum length of returned content (in characters), default is no limit
    - `returnHtml`: Whether to return HTML content instead of Markdown, default is false
    - `returnText`: Whether to return plain text (`innerText` of the page body) instead of Markdown. Skips Readability extraction and Markdown conversion. Default is false. When omitted, the response is the same Markdown output as before
    - `waitForNavigation`: Whether to wait for an additional navigation after the initial response. Default is false
    - `navigationTimeout`: Maximum time to wait for additional navigation in milliseconds, default is 10000 (10 seconds)
    - `disableMedia`: Whether to disable media resources (images, stylesheets, fonts, media), default is true
    - `debug`: Whether to enable debug mode (showing browser window), overrides the --debug command line flag if specified

- `fetch_urls` - Batch retrieve web page content from multiple URLs in parallel
  - Uses multi-tab parallel fetching for improved performance
  - Returns combined results with clear separation between webpages
  - Supports the following parameters:
    - `urls`: Array of URLs to fetch (required parameter)
    - Other parameters are the same as `fetch_url`

- `browser_install` - Install Playwright Chromium browser binary automatically

  - Installs required Chromium browser binary when not available
  - Available when runtime browser installation is enabled
  - Supports the following parameters:
    - `withDeps`: Install system dependencies required by Chromium browser, default is false
    - `force`: Force installation even if Chromium is already installed, default is false

### MCP response format

The text result keeps the title, URL and requested Markdown, HTML or plaintext. It reports errors inline and keeps available response bodies. Batch text keeps its numbered page boundaries.

`fetch_url` also returns `structuredContent` with `requestedUrl`, `finalUrl`, `statusCode`, `statusText`, `success`, `contentType`, `durationMs`, `content`, and an optional `error` with a `type` and `message`. `fetch_urls` returns the same shape for each URL in `structuredContent.results`, in request order. Success means a 2xx response was processed without a fetch error. Fields that require an HTTP response are null when none was received. Transport errors distinguish timeout, DNS, TLS, connection and redirect failures.

### Direct HTTP and browser capacity

Both fetch tools accept `fetchMode`.

- `auto` uses direct HTTP for RSS, Atom and XML feed URLs. It uses Chromium for other URLs and falls back to direct HTTP if Chromium fails or is busy. Each result identifies its `transport` and includes the original browser failure in `fallback` when applicable.
- `http` uses direct HTTP for every URL and returns feed markup as supplied by the website. Browser-specific options such as `waitUntil` apply to Chromium only. Direct HTTP checks redirect destinations and resolved addresses, follows up to five redirects and caps each response body at 2 MiB.
- `browser` requires Chromium. It reports a `BROWSER_ERROR` if the browser fails and `RESOURCE_BUSY` if another job is using the browser.

One Chromium job can run at a time, with up to two pages loading concurrently in a batch. The navigation time budget is shared by the batch, including any fallback. Direct HTTP is also bounded to eight active requests across sessions.

Run `npm test` to exercise these cases against local HTTP fixtures with Chromium, including browser identity and overlapping MCP sessions.

## Tips

### Handling Special Website Scenarios

#### Handling additional navigations

- **Wait for a second navigation**: For websites that load a new document after the first response, include in your prompt:

  ```
  Please wait for the page to fully load
  ```

  This will use the `waitForNavigation: true` parameter.

- **Increase Timeout Duration**: For websites that load slowly:
  ```
  Please set the page loading timeout to 60 seconds
  ```
  This adjusts both `timeout` and `navigationTimeout` parameters accordingly.

#### Content Retrieval Adjustments

- **Preserve Original HTML Structure**: When content extraction might fail:

  ```
  Please preserve the original HTML content
  ```

  Sets `extractContent: false` and `returnHtml: true`.

- **Fetch Complete Page Content**: When extracted content is too limited:

  ```
  Please fetch the complete webpage content instead of just the main content
  ```

  Sets `extractContent: false`.

- **Return Content as HTML**: When HTML format is needed instead of default Markdown:
  ```
  Please return the content in HTML format
  ```
  Sets `returnHtml: true`.

- **Return Visible Text Only**: When Markdown markup is unnecessary:
  ```
  Please return only the visible text
  ```
  Sets `returnText: true`.

### Request targets

`fetch_url` and `fetch_urls` accept only `http:` and `https:` URLs. Loopback, private, link-local, and cloud-metadata targets are blocked by default, including numeric IP spellings (decimal, hex, octal, and short forms) and names such as `localhost` and `metadata.google.internal`. Set `FETCHER_MCP_ALLOW_PRIVATE_IPS=true` to allow those targets, including blocked hostnames.

A hostname that is not itself on the block list is not looked up before the browser fetches it, and redirects are not checked again. A name that resolves to a private address, or a redirect onto an internal address, can still reach that address.

### Debugging and Authentication

#### Enabling Debug Mode

- **Dynamic Debug Activation**: To display the browser window during a specific fetch operation:
  ```
  Please enable debug mode for this fetch operation
  ```
  This sets `debug: true` even if the server was started without the `--debug` flag.

#### Using Custom Cookies for Authentication

- **Manual Login**: To login using your own credentials:

  ```
  Please run in debug mode so I can manually log in to the website
  ```

  Sets `debug: true` or uses the `--debug` flag, keeping the browser window open for manual login.

- **Interacting with Debug Browser**: When debug mode is enabled:

  1. The browser window remains open
  2. You can manually log into the website using your credentials
  3. After login is complete, content will be fetched with your authenticated session

- **Enable Debug for Specific Requests**: Even if the server is already running, you can enable debug mode for a specific request:
  ```
  Please enable debug mode for this authentication step
  ```
  Sets `debug: true` for this specific request only, opening the browser window for manual login.

## Development

### Install Dependencies

```bash
npm install
```

### Install Playwright Browser

Install the browsers needed for Playwright:

```bash
npm run install-browser
```

### Build the Server

```bash
npm run build
```

## Debugging

Use MCP Inspector for debugging:

```bash
npm run inspector
```

You can also enable visible browser mode for debugging:

```bash
node build/index.js --debug
```

## Related Projects

- [g-search-mcp](https://github.com/jae-jae/g-search-mcp): A powerful MCP server for Google search that enables parallel searching with multiple keywords simultaneously. Perfect for batch search operations and data collection.

## License

Licensed under the [MIT License](https://choosealicense.com/licenses/mit/)

[![Powered by DartNode](https://dartnode.com/branding/DN-Open-Source-sm.png)](https://dartnode.com "Powered by DartNode - Free VPS for Open Source")
