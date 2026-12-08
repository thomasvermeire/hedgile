// Secrets are not in wrangler.jsonc, so `wrangler types` cannot see them.
// They are declared here (merged into Env) and validated in src/config/env.ts.
interface HedgileSecrets {
  /** Neon Postgres connection string (pooled), e.g. postgresql://user:pass@ep-x-pooler.eu-central-1.aws.neon.tech/hedgile?sslmode=require */
  DATABASE_URL: string;
  /** Signs the session cookie: at least 32 random characters. */
  SESSION_SECRET: string;
  /** LaimonID (OpenID Connect) pool: public values, set as vars once the pool is active. */
  LAIMON_ID_ISSUER?: string;
  LAIMON_ID_CLIENT_ID?: string;
  LAIMON_ID_AUDIENCE?: string;
  /** The Claude connector's LaimonID app (client id is a var; audience is optional). */
  LAIMON_ID_CONNECTOR_AUDIENCE?: string;
  /** The first admin: their first LaimonID sign-in with this email makes them admin of Hedgile. */
  BOOTSTRAP_ADMIN_EMAIL?: string;
  ANTHROPIC_API_KEY?: string;
}
declare namespace Cloudflare {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface Env extends HedgileSecrets {}
}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface Env extends HedgileSecrets {}
