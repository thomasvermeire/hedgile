/**
 * Settings > Integrations: what the page shows. Browser-safe types and wording. Only public
 * values (the issuer, client ids, the connector address) and set / not set or working / failing
 * ever appear here; a secret's value never does.
 */

export type StorageStatus = { status: 'working' } | { status: 'failing'; error: string };

export interface IntegrationsView {
  connector: { url: string; clientIdSet: boolean; clientId: string | null; configured: boolean };
  laimonId: {
    issuer: string | null;
    issuerSet: boolean;
    clientIdSet: boolean;
    clientId: string | null;
  };
  storage: StorageStatus;
  email: { configured: boolean; note: string };
  anthropic: { keySet: boolean; note: string };
}

export const EMAIL_NOT_CONFIGURED_NOTE =
  'Not configured: Hedgile sends no email today, so messages are only logged.';

export const NO_AI_KEY_NOTE =
  'No AI key on purpose: AI work happens through Claude and the connector, with your own sign-in. The Laimon panel is the one exception and only switches on when this key is set.';
