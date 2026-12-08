import { z } from 'zod';
import type { Tenant } from '../../tenancy/tenant.js';
import type { Logger } from '../../utils/logger.js';

/** The signed-in person behind a connector request (from the verified LaimonID token and the users table). */
export interface Principal {
  userId: string;
  name: string | null;
  email: string;
  memberships: { organisationId: string; organisationName: string; role: 'admin' | 'user' }[];
}

/** What every tool gets: who asks, where Hedgile lives (for `url`s), the clock and the logger. */
export interface UserContext {
  principal: Principal;
  /** `https://<host>`, no trailing slash. */
  baseUrl: string;
  now: () => Date;
  logger: Logger;
}

/** What an organisation tool gets: the caller's tenant (same checks as the browser; audit and provenance say via Claude). */
export interface OrgContext extends UserContext {
  tenant: Tenant;
  /** The R2 bucket of the Worker (uploaded documents). */
  bucket: R2Bucket;
  /** Run work after the answer (valuation runs); awaited when the platform has no way to defer it. */
  runInBackground: (task: () => Promise<unknown>) => Promise<void>;
}

/** An extra item of the tool result's `content` (MCP spec: text, or an embedded resource such as a PDF). */
export type ExtraContent =
  | { type: 'text'; text: string }
  | { type: 'resource'; resource: { uri: string; mimeType: string; blob: string } };

/**
 * A tool result that carries more than structured data: `content` is the extra items (what the model
 * reads), `structured` stays small and is what `structuredContent` holds.
 */
export class ContentResult {
  constructor(
    readonly structured: Record<string, unknown>,
    readonly content: ExtraContent[]
  ) {}
}

type ToolOutput = Record<string, unknown> | ContentResult;

interface ToolBase {
  name: string;
  title: string;
  description: string;
  /** JSON Schema of the arguments. */
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
}

export type McpTool =
  | (ToolBase & {
      scope: 'user';
      execute(ctx: UserContext, args: unknown): Promise<ToolOutput>;
    })
  | (ToolBase & {
      scope: 'organisation';
      execute(ctx: OrgContext, args: unknown): Promise<ToolOutput>;
    });

/** A tool failure Claude should read and act on (wrong input, not allowed, not found). */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

/** Every organisation tool also takes `organisationId`, for people who belong to several. */
export const organisationIdField = z
  .string()
  .trim()
  .min(1)
  .optional()
  .describe(
    'The organisation to act in. Only needed when you belong to more than one (whoami lists them).'
  );

interface Definition<S extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
  /** Writes change data; reads never do. Claude has no delete, archive, role or export tool. */
  readOnly: boolean;
}

function schemaOf(input: z.ZodObject, withOrganisation: boolean): z.ZodObject {
  return withOrganisation ? input.extend({ organisationId: organisationIdField }) : input;
}

function jsonSchema(schema: z.ZodObject): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
  return rest;
}

/** A tool that works in one organisation: the arguments are checked with Zod, then `run` gets the tenant. */
export function organisationTool<S extends z.ZodObject>(
  def: Definition<S> & {
    run: (ctx: OrgContext, input: z.output<S>) => Promise<ToolOutput>;
  }
): McpTool {
  const schema = schemaOf(def.input, true);
  return {
    name: def.name,
    title: def.title,
    description: def.description,
    readOnly: def.readOnly,
    scope: 'organisation',
    inputSchema: jsonSchema(schema),
    execute: (ctx, args) => def.run(ctx, def.input.parse(stripOrganisation(args))),
  };
}

/** A tool about the person, not one organisation (whoami). */
export function userTool<S extends z.ZodObject>(
  def: Definition<S> & {
    run: (ctx: UserContext, input: z.output<S>) => Promise<Record<string, unknown>>;
  }
): McpTool {
  return {
    name: def.name,
    title: def.title,
    description: def.description,
    readOnly: def.readOnly,
    scope: 'user',
    inputSchema: jsonSchema(def.input),
    execute: (ctx, args) => def.run(ctx, def.input.parse(args ?? {})),
  };
}

/** The arguments without `organisationId`, which the server reads before the tool runs. */
export function stripOrganisation(args: unknown): unknown {
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    const { organisationId: _organisationId, ...rest } = args as Record<string, unknown>;
    return rest;
  }
  return args ?? {};
}
