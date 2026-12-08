import { z } from 'zod';
import { LOG_LEVELS } from '../utils/logger.js';

const optionalText = z
  .string()
  .optional()
  .transform((value) => (value?.trim() ? value.trim() : undefined));

/**
 * The Worker's settings: vars from wrangler.jsonc plus secrets. Checked on the
 * first request each Worker instance serves (Workers have no separate start-up).
 */
export const envSchema = z.object({
  APP_ENV: z.enum(['development', 'test', 'production']).default('production'),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine((value) => /^postgres(ql)?:\/\/\S+$/.test(value), {
      message: 'DATABASE_URL must be a postgres:// connection string',
    }),
  // LaimonID (OpenID Connect) pool: all three arrive together when Laimonade activates it.
  LAIMON_ID_ISSUER: optionalText.pipe(z.url().optional()),
  LAIMON_ID_CLIENT_ID: optionalText,
  LAIMON_ID_AUDIENCE: optionalText,
  // The Claude connector (/mcp): the LaimonID "Claude connector" server app. No secret here: the
  // client secret is entered by the user in claude.ai's connector settings.
  LAIMON_ID_CONNECTOR_CLIENT_ID: optionalText,
  LAIMON_ID_CONNECTOR_AUDIENCE: optionalText,
  // The first admin: their first LaimonID sign-in with this email makes them admin of Hedgile.
  BOOTSTRAP_ADMIN_EMAIL: optionalText.pipe(z.email().optional()),
  ANTHROPIC_API_KEY: z
    .string()
    .optional()
    .transform((value) => (value ? value : undefined)),
  LAIMON_MODEL: z.string().min(1).default('claude-opus-5-5'),
});

export type AppConfig = z.infer<typeof envSchema>;

export interface LaimonIdConfig {
  issuer: string;
  clientId: string;
  /** Defaults to the client id. */
  audience: string;
}

/** The LaimonID settings, or null while the pool is not configured (sign-in is then unavailable). */
export function laimonIdConfig(config: AppConfig): LaimonIdConfig | null {
  const issuer = config.LAIMON_ID_ISSUER;
  const clientId = config.LAIMON_ID_CLIENT_ID;
  if (!issuer || !clientId) return null;
  return { issuer, clientId, audience: config.LAIMON_ID_AUDIENCE ?? clientId };
}

export interface ConnectorConfig {
  issuer: string;
  clientId: string;
  /** The `aud` a connector token must carry (besides the resource address); defaults to the connector client id. */
  audience: string;
}

/** The Claude connector settings, or null while it is not configured (/mcp then answers 503). */
export function connectorConfig(config: AppConfig): ConnectorConfig | null {
  const issuer = config.LAIMON_ID_ISSUER;
  const clientId = config.LAIMON_ID_CONNECTOR_CLIENT_ID;
  if (!issuer || !clientId) return null;
  return { issuer, clientId, audience: config.LAIMON_ID_CONNECTOR_AUDIENCE ?? clientId };
}

export class ConfigError extends Error {
  constructor(public readonly problems: { setting: string; problem: string }[]) {
    super(`Invalid configuration: ${problems.map((p) => p.setting).join(', ')}`);
    this.name = 'ConfigError';
  }
}

const cache = new WeakMap<object, AppConfig>();

/**
 * Validate the Worker env once per instance and return typed settings.
 * @throws ConfigError naming each invalid or missing setting
 */
export function getConfig(env: object): AppConfig {
  const cached = cache.get(env);
  if (cached) return cached;
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => ({
        setting: issue.path.join('.'),
        problem: issue.message,
      }))
    );
  }
  cache.set(env, result.data);
  return result.data;
}
