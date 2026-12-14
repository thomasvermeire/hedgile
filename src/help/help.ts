/**
 * The one help source. The Claude page, the '?' menu in the top bar and the `get_help` tool of the
 * connector all read this file, so what a person sees on screen and what Claude answers match.
 * Browser-safe and pure: no imports, no I/O. Write each text from what the app really does.
 */

/** One step of a guided tour: go to `route`, point at the element carrying `data-tour="<target>"`. */
export interface WalkthroughStep {
  route: string;
  target: string;
  text: string;
}

/** A prompt a person can copy. `{name}` is replaced by the signed-in user's own name (`renderPrompt`). */
export interface StarterPrompt {
  id: string;
  label: string;
  text: string;
}

export interface HelpTopic {
  id: string;
  title: string;
  summary: string;
  paragraphs: string[];
  bullets: string[];
  walkthrough?: WalkthroughStep[];
  prompts?: StarterPrompt[];
}

export interface HelpIndexEntry {
  id: string;
  title: string;
  summary: string;
}

/** The path of the connector on this deployment (`${origin}/mcp`). */
export const CONNECTOR_PATH = '/mcp';

const topics: HelpTopic[] = [
  {
    id: 'connect',
    title: 'Connect Claude',
    summary:
      'Add Hedgile as a connector in claude.ai, sign in with LaimonID, and switch it on in each chat.',
    paragraphs: [
      'Hedgile has a built-in connector. Once it is added in claude.ai, Claude can read your Hedgile data and enter figures for you. Claude acts with your own LaimonID sign-in, so every change carries your name. There is no "Claude" user and Hedgile holds no AI key.',
      'The address to paste is shown, with a copy button, on the Claude page in the menu.',
    ],
    bullets: [
      'In claude.ai open Settings > Connectors and choose Add custom connector.',
      'Paste the connector address from the Claude page.',
      'Open Advanced settings and enter the OAuth client id and client secret your admin got from the Laimon console.',
      'Click Connect and sign in with LaimonID.',
      'In EACH chat: click + > Connectors and switch Hedgile on. This is the step everyone misses: a connector that is added but not switched on in the chat is invisible to Claude.',
    ],
    walkthrough: [
      {
        route: '/claude',
        target: 'claude-url',
        text: 'Copy the connector address. You paste it into claude.ai when you add a custom connector.',
      },
      {
        route: '/claude',
        target: 'claude-status',
        text: 'This badge says whether the connector is switched on for this deployment. If it says Not configured, ask an admin.',
      },
      {
        route: '/claude',
        target: 'claude-steps',
        text: 'Follow these steps in claude.ai: add the connector, Connect, sign in with LaimonID, then switch Hedgile on in each chat.',
      },
      {
        route: '/claude',
        target: 'claude-prompts',
        text: 'Copy a starter prompt into a chat to try it. The second one proves your own name is recorded.',
      },
      {
        route: '/claude',
        target: 'claude-reconnect',
        text: 'When your LaimonID session expires, claude.ai shows Connect again: click it and sign in.',
      },
    ],
  },
  {
    id: 'claude',
    title: 'Working with Claude',
    summary:
      'What Claude can do in Hedgile, two prompts to start with, and what to do when the sign-in expires.',
    paragraphs: [
      'Claude works with your role: what you may not do in Hedgile, Claude may not do for you. Figures that Claude enters are stored like any other entry, with provenance that names you.',
      'Claude never invents figures: it reads them from Hedgile or from what you tell it.',
      'When your LaimonID session expires, claude.ai shows Connect again. Click it and sign in; your chats and your Hedgile data are untouched.',
    ],
    bullets: [
      'Ask for lists: contracts, deliveries, lots, prices, hedging lines and valuation runs.',
      'Give Claude a document, the upload-once way: open Process > Documents and drop the PDF in Hedgile; then ask Claude, with the Hedgile connector on, to read document <reference> and draft it. Claude fetches the PDF itself, so you upload it only once.',
      'Or attach the PDF in the claude.ai chat and ask Claude to put it in Hedgile: Claude drafts it, and you attach the PDF on the draft page before you confirm (claude.ai cannot hand the file to Hedgile).',
      'Teach Claude how your documents are read: on the draft page use Teach me, or accept the offer to turn your changes into rules when you confirm. Claude gets the rules of your team with list_document_kinds and follows them; Re-read with current rules shows what changed. Admins manage the rules in Settings > Document reading.',
      'Claude reads purchase and sales contracts, proforma, provisional and final invoices, and certificates of inspection and analysis (list_document_kinds lists the kinds).',
      'Either way Claude only creates a draft: you check the values, Hedgile proposes the contract or delivery, and the contract, invoice or certificate is created when you confirm.',
      'Ask Claude to add a manual price, then open the price in Hedgile: its provenance shows your own name.',
      'Ask "how does Hedgile ..." questions: Claude answers from this help text (the get_help tool).',
    ],
    prompts: [
      {
        id: 'list-open-purchase-contracts',
        label: 'List the open purchase contracts',
        text: 'List the open purchase contracts in Hedgile.',
      },
      {
        id: 'price-with-my-name',
        label: 'Add a price and check it carries your name',
        text: 'In Hedgile, add the LME Nickel Cash Settlement price of 2 January 2019: 10,440 USD/t. Then show me who the price was recorded by: it should be {name}.',
      },
    ],
  },
  {
    id: 'settings',
    title: 'Settings',
    summary:
      'Organisation settings: books, markets, calendars, currencies, units, quality stages, parameters, and for admins access, recent changes and integrations.',
    paragraphs: [
      'Settings is a group in the main menu, one entry per section. Admins change them; members read what they need elsewhere. Changes to parameters, access and the reporting currency are audited.',
      'Sections shown with a lock are pre-set and not available yet.',
    ],
    bullets: [
      'Books: the metals the organisation keeps books for, with their active periods.',
      'Markets, Calendars: metal references and the days each one publishes a price.',
      'Currencies and Units of measure: the reporting currency, conversion factors and rounding rules.',
      'Quality stages and Parameters: which analysis stages are active, and tolerances such as the three-way match.',
      'Document reading: the rules the team taught about how documents are read (per document kind, optionally per vendor). Everyone reads them; admins add, edit and turn them off. Anyone can teach a rule from the draft page.',
      'Access and Recent changes (admins only): who signed in, their role, and what changed. On Access an admin invites people by email and role; the invited person signs in with LaimonID using that email. Hedgile does not send the email yet, so you copy the message and send it yourself.',
      'Integrations (admins only): whether the Claude connector, LaimonID, document storage and email are working. Secrets are never shown, only whether they are set.',
    ],
    walkthrough: [
      {
        route: '/settings',
        target: 'settings-nav',
        text: 'The Settings sections, in the main menu. Admin-only sections are hidden from members.',
      },
    ],
  },
  {
    id: 'market-data',
    title: 'Market data',
    summary:
      'Metal prices per reference: KNOWN and LAST KNOWN, manual entry, CSV upload and download.',
    paragraphs: [
      "Market Data > Metals has one entry per active metal reference. A price is stored in USD per kg; the reference's own unit (kg, lb or mt) only says how it is typed, uploaded and shown.",
      'A price is KNOWN when it was published for the asked date, and LAST KNOWN when the latest earlier price stands in because that date has none yet.',
    ],
    bullets: [
      "A price date must be a publication day of the reference's calendar, and not in the future outside test mode.",
      'Add a price by hand, or upload a CSV: Date, then one column per reference.',
      'An upload never overwrites a date that already has a price; differing prices come back as conflicts.',
      'After a price is saved you can start a valuation run for that date.',
    ],
  },
  {
    id: 'purchasing',
    title: 'Purchasing',
    summary:
      'Purchase contracts with items and pricing conditions, call-offs, deliveries, lots and checks.',
    paragraphs: [
      'A purchase contract (PC000001) references a vendor from master data and has items, charges, container limits and pricing conditions. Call-offs, deliveries and lots hang below it, numbered from the contract.',
      'Saving a contract keeps its pricing lines in step and generates the metal hedging lines for a final quotational period.',
    ],
    bullets: [
      'Contract overview: items, figures with provenance, and the checks (spec, goods receipt, three-way match).',
      'Deliveries create lots; the active quality of a lot is its final analysis, else PA, else TA.',
      'Process > Purchasing > Invoices lists the purchase invoices with their match status; open one to see its weights, water %, assays and, for a final invoice, the balance after the provisional payments.',
      'Documents (PDF) are attached to the object they belong to.',
      'Laimon or Claude can read a document into a draft (for Claude, upload it at Process > Documents first); nothing is created until you confirm it.',
    ],
  },
  {
    id: 'sales',
    title: 'Sales',
    summary:
      'Sales contracts, drafted with Laimon, with the same call-off, delivery and lot flow as purchasing.',
    paragraphs: [
      'A sales contract (SC000001) references a customer from master data. A sales contract can be drafted from a conversation: Laimon reads what you say into the essentials, the server asks only for what is missing, and a PDF is generated once it is complete.',
      'The draft is not the contract: it becomes one when you confirm it, with the PDF attached.',
      'A sales contract you already have as a PDF can be read through Claude: upload it at Process > Documents and ask Claude to read it; Claude drafts it as a sales contract (kind sales_contract in list_document_kinds), with the customer, our contract number and the buyer\u2019s purchase order, the delivery terms (Incoterms rule, named place, version) and the country of origin. You check it and confirm it into a sales contract.',
    ],
    bullets: [
      'The customer counts as present only when it is linked to master data.',
      'Clauses you edit are kept when the wording is rebuilt.',
      'A backdated posting date is flagged, never blocked.',
    ],
  },
  {
    id: 'quality',
    title: 'Quality',
    summary:
      'Inspection lots, analyses per quality stage, certificates of analysis and the checks against the contract.',
    paragraphs: [
      'Quality stages (TA typical, PA provisional, FA final, and any you add) say how reliable an analysis is. A lot is judged on its active quality: FA, else PA, else TA.',
      "A lot analysis is compared with the contract's minimum and maximum per element; at a limit is within.",
    ],
    bullets: [
      'Inspection lots and analyses are numbered IL000001 and CE000001.',
      'Certificates are matched to a contract by the printed reference; Laimon asks when it is not unique.',
      'Deviations are flagged only when strictly above the tolerance.',
    ],
  },
  {
    id: 'valuation-and-reporting',
    title: 'Valuation and reporting',
    summary:
      'Hedging lines, valuation runs on a run date, the Metal Report and strategic inventory.',
    paragraphs: [
      'The hedging engine splits a final quotational period into one hedging line per quote day. A line is KNOWN once its price is published and is then frozen: a change adds a reversal line and a new line.',
      'A valuation run values the positions on a run date and saves a snapshot. Its Metal Report (inventory, purchases, sales, commitments, open, short and long positions) never changes afterwards.',
    ],
    bullets: [
      'Only entries with a posting date on or before the run date count.',
      'Every figure in the report can be opened to see how it was calculated.',
      'Two runs can be compared: lines that became KNOWN and the change in exposure.',
      'Strategic inventory moves purchased, final lots out of the hedged position; it needs the auditor notice to be acknowledged.',
    ],
  },
];

/** The topic ids, in the order of the index. */
export const helpTopicIds: readonly string[] = topics.map((t) => t.id);

/** Every topic, in order. */
export function allHelpTopics(): HelpTopic[] {
  return topics;
}

/** One line per topic. */
export function helpIndex(): HelpIndexEntry[] {
  return topics.map(({ id, title, summary }) => ({ id, title, summary }));
}

/** A topic by id, or null. */
export function helpTopic(id: string): HelpTopic | null {
  return topics.find((t) => t.id === id) ?? null;
}

/**
 * What `get_help` answers: no topic gives the index; a known topic gives its full text and
 * walkthrough; an unknown topic gives an error naming the topics that exist.
 */
export type GetHelpResult =
  { topics: HelpIndexEntry[] } | { topic: HelpTopic } | { error: string; topics: string[] };

export function getHelp(topic?: string): GetHelpResult {
  if (topic === undefined || topic.trim() === '') return { topics: helpIndex() };
  const found = helpTopic(topic.trim());
  if (found) return { topic: found };
  return { error: `Unknown help topic "${topic}".`, topics: [...helpTopicIds] };
}

/** Ready for the MCP tool registration: the plain JSON the `get_help` tool returns. */
export function getHelpToolResult(input: { topic?: string }): GetHelpResult {
  return getHelp(input.topic);
}

/** A starter prompt with the signed-in user's own name filled in. */
export function renderPrompt(prompt: StarterPrompt, userName: string): string {
  return prompt.text.replaceAll('{name}', userName);
}

/** The topics that carry a walkthrough: the guided tours. */
export function tours(): HelpTopic[] {
  return topics.filter((t) => t.walkthrough && t.walkthrough.length > 0);
}
