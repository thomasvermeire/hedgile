/**
 * The MCP protocol on JSON-RPC 2.0, hand-rolled (stateless streamable HTTP, JSON answers): initialize,
 * notifications/initialized, ping, tools/list and tools/call. No Hono here; the route passes in who is
 * calling and how to reach the database.
 */
import type { Db } from '../db/client.js';
import { loadTenant } from '../tenancy/access-check.server.js';
import { explainCause, isTechnicalFailure, type Notice } from '../notices/notices.js';
import type { Logger } from '../utils/logger.js';
import { describeToolError } from './errors.js';
import { allTools } from './tools/index.js';
import { ContentResult, type McpTool, type OrgContext, type Principal } from './tools/types.js';
import { viaClaude } from './via.server.js';

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

/** What Claude is told when it connects (the `instructions` of the initialize result). */
export const SERVER_INSTRUCTIONS = [
  'Hedgile is a metals trading and hedging app. You act as the signed-in person, in their organisation and with their role; everything you add is recorded under their name.',
  'Amounts and quantities are decimal strings (never floating point numbers). Quote them as given and do not round them yourself.',
  'An unknown figure is null, never 0: say it is not known rather than reading it as zero.',
  'Every record carries a `url` a person can open in Hedgile: give it when you mention a record.',
  'Dates are ISO (YYYY-MM-DD). A price is KNOWN when published for the asked date and LAST_KNOWN when an earlier price stands in for it.',
  'Admin-only settings stay admin-only. You cannot delete, archive, disable or export anything and you cannot change roles.',
  'When the person refers to a document they uploaded in Hedgile (New document), use list_documents and get_document to fetch the PDF, read it, call list_document_kinds, then create_document_draft with its documentId and every field, and give the person the link: they check the values and confirm. When the person attaches the PDF in the chat instead, call list_document_kinds, read it, call create_document_draft without documentId and tell them to attach the PDF on the draft page before confirming. When the person asks you to read a document again (a draft that is not confirmed), fetch it with get_document and call create_document_draft with the same documentId: it saves a new reading version and the person sees old and new values and accepts them; their hand edits are never overwritten. A confirmed draft cannot be read again (a new draft is needed). list_document_kinds also returns the reading rules this team taught for each kind: follow the ones that apply to the document, and pass the id of the rule that shaped a value as ruleId of that field. When the person asks you to remember how a kind of document is read, call add_reading_rule. You never create the contract, invoice or certificate yourself.',
  'If the person belongs to more than one organisation, pass organisationId (whoami lists them).',
  'Call get_help before guessing how Hedgile works, what a figure means or why something cannot be done.',
].join('\n');

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | {
      jsonrpc: '2.0';
      id: string | number | null;
      error: { code: number; message: string; data?: unknown };
    };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

export interface McpHost {
  principal: Principal;
  baseUrl: string;
  db: Db;
  now: () => Date;
  logger: Logger;
  runInBackground: (task: () => Promise<unknown>) => Promise<void>;
  bucket: R2Bucket;
  /** Defaults to every tool; tests pass a subset. */
  tools?: McpTool[];
}

/** The icons Claude shows for the connector (MCP `Implementation.icons`), served from `public/`. */
export function serverIcons(baseUrl: string): { src: string; mimeType: string; sizes: string[] }[] {
  return [
    { src: `${baseUrl}/favicon.svg`, mimeType: 'image/svg+xml', sizes: ['any'] },
    { src: `${baseUrl}/icon-192.png`, mimeType: 'image/png', sizes: ['192x192'] },
    { src: `${baseUrl}/icon-512.png`, mimeType: 'image/png', sizes: ['512x512'] },
  ];
}

function failure(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function isRequestShape(message: unknown): message is JsonRpcRequest {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
  const m = message as Record<string, unknown>;
  return m.jsonrpc === '2.0' && typeof m.method === 'string';
}

/** The tool's result as MCP wants it: structured content plus a text copy for clients that only read text. */
function toolResult(output: Record<string, unknown> | ContentResult) {
  if (output instanceof ContentResult) {
    return { content: output.content, structuredContent: output.structured };
  }
  const value = output;
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
  };
}

/**
 * What the call could not finish although it succeeded (src/notices): in the structured result as
 * `notices` and as one more text item, so Claude can tell the person the cause.
 */
function withNotices(result: ReturnType<typeof toolResult>, notices: readonly Notice[]) {
  if (notices.length === 0) return result;
  const text = [
    'Done, but not everything was finished:',
    ...notices.map((n) => `- ${n.title}: ${n.cause}`),
  ].join('\n');
  const structured = { ...((result.structuredContent ?? {}) as Record<string, unknown>), notices };
  // The notice comes first, so it is read; the JSON copy of a plain result matches the structured one.
  const copy = JSON.stringify(result.structuredContent ?? null, null, 2);
  const content = result.content.map((item) =>
    item.type === 'text' && 'text' in item && item.text === copy
      ? { ...item, text: JSON.stringify(structured, null, 2) }
      : item
  );
  return {
    ...result,
    content: [{ type: 'text', text }, ...content],
    structuredContent: structured,
  };
}

function toolFailure(message: string) {
  return { content: [{ type: 'text', text: message }], isError: true };
}

function describeTool(tool: McpTool) {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      title: tool.title,
      readOnlyHint: tool.readOnly,
      destructiveHint: false,
      idempotentHint: tool.readOnly,
      openWorldHint: false,
    },
  };
}

async function callTool(host: McpHost, params: unknown) {
  const body = (params ?? {}) as { name?: unknown; arguments?: unknown };
  const name = typeof body.name === 'string' ? body.name : '';
  const tool = (host.tools ?? allTools).find((t) => t.name === name);
  if (!tool) return null;

  const base = {
    principal: host.principal,
    baseUrl: host.baseUrl,
    now: host.now,
    logger: host.logger,
  };
  try {
    if (tool.scope === 'user') {
      return toolResult(await tool.execute(base, body.arguments));
    }
    const chosen = organisationOf(host.principal, body.arguments);
    if (typeof chosen === 'string') return toolFailure(chosen);
    // The same membership and disabled checks as the browser, on every call.
    const access = await loadTenant(host.db, host.now(), {
      userId: host.principal.userId,
      organisationId: chosen.organisationId,
      sessionVersion: null,
    });
    if (!access.ok) {
      return toolFailure(
        access.reason === 'disabled'
          ? 'Your Hedgile access is disabled. Ask an admin of your organisation.'
          : 'You are no longer a member of this organisation.'
      );
    }
    const ctx: OrgContext = {
      ...base,
      tenant: viaClaude(access.tenant),
      runInBackground: host.runInBackground,
      bucket: host.bucket,
    };
    return withNotices(
      toolResult(await tool.execute(ctx, body.arguments)),
      ctx.tenant.notices ?? []
    );
  } catch (error) {
    const message = describeToolError(error);
    if (message !== null) return toolFailure(message);
    host.logger.error('MCP tool failed', {
      tool: tool.name,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    });
    const raw = error instanceof Error ? error.message : String(error);
    return toolFailure(
      isTechnicalFailure(raw)
        ? `Hedgile could not finish this: ${explainCause(raw)}`
        : 'Something went wrong in Hedgile. Try again, or tell the person.'
    );
  }
}

/** The organisation a call is for: the only one, the one named, or a message listing the choices. */
function organisationOf(
  principal: Principal,
  args: unknown
): Principal['memberships'][number] | string {
  const raw =
    args && typeof args === 'object' ? (args as Record<string, unknown>).organisationId : undefined;
  const memberships = principal.memberships;
  const list = memberships.map((m) => `${m.organisationName} (${m.organisationId})`).join(', ');
  if (typeof raw === 'string' && raw.trim()) {
    const found = memberships.find((m) => m.organisationId === raw.trim());
    return (
      found ?? `You are not a member of organisation ${raw.trim()}. Your organisations: ${list}.`
    );
  }
  const only = memberships[0];
  if (memberships.length === 1 && only) return only;
  return `You belong to several organisations. Pass organisationId, one of: ${list}.`;
}

/** Answer one JSON-RPC message; null for a notification (nothing to send back). */
export async function handleMessage(
  host: McpHost,
  message: unknown
): Promise<JsonRpcResponse | null> {
  if (!isRequestShape(message)) return failure(null, INVALID_REQUEST, 'Not a JSON-RPC 2.0 request');
  const hasId = message.id !== undefined && message.id !== null;
  const id = hasId ? (message.id as string | number) : null;
  if (!hasId) return null; // notifications/initialized, notifications/cancelled, ...

  switch (message.method) {
    case 'initialize': {
      const asked = (message.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      const version =
        typeof asked === 'string' &&
        (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(asked)
          ? asked
          : LATEST_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: version,
          capabilities: { tools: { listChanged: false } },
          serverInfo: {
            name: 'hedgile',
            title: 'Hedgile',
            version: '1.0.0',
            websiteUrl: host.baseUrl,
            icons: serverIcons(host.baseUrl),
          },
          instructions: SERVER_INSTRUCTIONS,
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: (host.tools ?? allTools).map(describeTool) } };
    case 'tools/call': {
      const result = await callTool(host, message.params);
      if (!result) return failure(id, INVALID_PARAMS, 'Unknown tool');
      return { jsonrpc: '2.0', id, result };
    }
    default:
      return failure(id, METHOD_NOT_FOUND, `Method not found: ${message.method}`);
  }
}

/** Answer a parsed body: one message, or a batch (older protocol versions). Null when there is nothing to send. */
export async function handleBody(
  host: McpHost,
  body: unknown
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return failure(null, INVALID_REQUEST, 'Empty batch');
    const answers = (await Promise.all(body.map((m) => handleMessage(host, m)))).filter(
      (a): a is JsonRpcResponse => a !== null
    );
    return answers.length > 0 ? answers : null;
  }
  return handleMessage(host, body);
}

export const parseErrorResponse = (): JsonRpcResponse => failure(null, PARSE_ERROR, 'Parse error');
