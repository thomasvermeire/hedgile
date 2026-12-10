import { getContractTool, listContractsTool, searchTool } from './contracts.js';
import { getDocumentTool, listDocumentKindsTool, listDocumentsTool } from './documents.js';
import { listCompaniesTool, listMaterialsTool, listPartnersTool } from './master-data.js';
import { listReadingRulesTool } from './reading-rules.js';
import { getHelpTool } from './help.js';
import { getPrices } from './prices.js';
import { listProcessObjects } from './process-objects.js';
import { getSettings } from './settings.js';
import type { McpTool } from './types.js';
import { getMetalReportTool, listValuationRuns } from './valuation.js';
import { whoami } from './whoami.js';
import { writeTools } from './write-tools.js';

/** Read tools: they change nothing. */
export const readTools: McpTool[] = [
  whoami,
  getHelpTool,
  getSettings,
  listCompaniesTool,
  listMaterialsTool,
  listPartnersTool,
  getPrices,
  listContractsTool,
  getContractTool,
  searchTool,
  listProcessObjects,
  listValuationRuns,
  getMetalReportTool,
  listDocumentKindsTool,
  listReadingRulesTool,
  listDocumentsTool,
  getDocumentTool,
];

/**
 * Every tool of the Claude connector. Claude can read and add; it has no delete, archive, disable,
 * role or export tool (a test checks the names), and each tool calls the same service functions as
 * the screens, so validation, roles, posting dates, provenance and audit are unchanged.
 */
export const allTools: McpTool[] = [...readTools, ...writeTools];
