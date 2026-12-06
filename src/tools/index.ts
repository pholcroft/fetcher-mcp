import { fetchUrlTool, fetchUrl } from './fetchUrl.js';
import { fetchUrlsTool, fetchUrls } from './fetchUrls.js';
import { browserInstallTool, browserInstall } from './browserInstall.js';

// Managed deployments bake Chromium into the image and can disable runtime installation.
const enableBrowserInstall = process.env.FETCHER_MCP_ENABLE_BROWSER_INSTALL !== "false";
export const tools = [fetchUrlTool, fetchUrlsTool, ...(enableBrowserInstall ? [browserInstallTool] : [])];

// Export tool implementations
export const toolHandlers = {
  [fetchUrlTool.name]: fetchUrl,
  [fetchUrlsTool.name]: fetchUrls,
  ...(enableBrowserInstall ? { [browserInstallTool.name]: browserInstall } : {}),
};
