import { CONNECTOR_PATH } from '../help/help.js';
import { createLogger, type Logger } from '../utils/logger.js';
import {
  EMAIL_NOT_CONFIGURED_NOTE,
  NO_AI_KEY_NOTE,
  type IntegrationsView,
  type StorageStatus,
} from './integrations.js';

/** A reserved key, far from attachment keys; each probe uses its own so probes never collide. */
const PROBE_PREFIX = '.hedgile-probe/';

function describeFailure(error: unknown): string {
  const text = error instanceof Error && error.message ? error.message : 'unknown error';
  return text.slice(0, 200);
}

/**
 * Checks document storage live: puts a tiny object under a reserved key, reads it back and
 * deletes it. Answers working or failing with the error message; never anything about the bucket.
 */
export async function probeStorage(
  bucket: R2Bucket,
  log: Logger,
  key = `${PROBE_PREFIX}${crypto.randomUUID()}`
): Promise<StorageStatus> {
  const payload = 'ok';
  try {
    await bucket.put(key, new TextEncoder().encode(payload).buffer as ArrayBuffer);
    const object = await bucket.get(key);
    if (!object) return { status: 'failing', error: 'The probe object could not be read back' };
    const text = await new Response(object.body).text();
    if (text !== payload) return { status: 'failing', error: 'The probe object came back changed' };
    await bucket.delete(key);
    return { status: 'working' };
  } catch (error) {
    log.warn('storage probe failed', { error: describeFailure(error) });
    // best effort: do not leave the probe behind
    await bucket.delete(key).catch(() => undefined);
    return { status: 'failing', error: describeFailure(error) };
  }
}

/** What Settings > Integrations shows for this deployment. Reads settings, never returns a secret. */
export async function getIntegrations(
  env: Env,
  origin: string,
  logLevel: Parameters<typeof createLogger>[0]
): Promise<IntegrationsView> {
  const log = createLogger(logLevel);
  const issuer = env.LAIMON_ID_ISSUER?.trim() || null;
  const clientId = env.LAIMON_ID_CLIENT_ID?.trim() || null;
  const connectorClientId = env.LAIMON_ID_CONNECTOR_CLIENT_ID?.trim() || null;
  return {
    connector: {
      url: `${origin}${CONNECTOR_PATH}`,
      clientIdSet: connectorClientId !== null,
      clientId: connectorClientId,
      configured: issuer !== null && connectorClientId !== null,
    },
    laimonId: { issuer, issuerSet: issuer !== null, clientIdSet: clientId !== null, clientId },
    storage: await probeStorage(env.ATTACHMENTS, log),
    email: { configured: false, note: EMAIL_NOT_CONFIGURED_NOTE },
    anthropic: { keySet: Boolean(env.ANTHROPIC_API_KEY?.trim()), note: NO_AI_KEY_NOTE },
  };
}
