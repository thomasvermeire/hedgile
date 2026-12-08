import type { McpTool } from './types.js';
import { whoami } from './whoami.js';

/**
 * Every tool of the Claude connector. Claude can read and add; it has no delete, archive, disable,
 * role or export tool (a test checks the names), and each tool calls the same service functions as
 * the screens, so validation, roles, posting dates, provenance and audit are unchanged.
 */
export const allTools: McpTool[] = [whoami];
