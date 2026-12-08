import { z } from 'zod';
import { getHelpToolResult } from '../../help/help.js';
import { userTool } from './types.js';

/** get_help: the same help text as the '?' menu and the Claude page (one source, `src/help/help.ts`). */
export const getHelpTool = userTool({
  name: 'get_help',
  title: 'Hedgile help',
  description:
    "How Hedgile works, from the same help text as the app's '?' menu: without a topic the index of topics, with a topic its text and walkthrough steps. Call it before guessing how something works or what a figure means.",
  readOnly: true,
  input: z.object({
    topic: z
      .string()
      .optional()
      .describe('A topic id from the index, e.g. "connect" or "valuation-and-reporting"'),
  }),
  run: async (_ctx, input) => ({ ...getHelpToolResult(input) }),
});
