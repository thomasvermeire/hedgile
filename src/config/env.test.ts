import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { SECRETS } from '../test/secrets.js';
import { ConfigError, getConfig, laimonIdConfig } from './env.js';

const valid = {
  APP_ENV: 'test',
  SESSION_SECRET: 'x'.repeat(32),
  DATABASE_URL: 'postgresql://user:password@ep-example-pooler.eu-central-1.aws.neon.tech/hedgile',
};

describe('getConfig', () => {
  it('returns typed settings with defaults', () => {
    const config = getConfig({ ...valid });
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.LAIMON_MODEL).toBe('claude-opus-5-5');
    expect(config.ANTHROPIC_API_KEY).toBeUndefined();
    expect(config.BOOTSTRAP_ADMIN_EMAIL).toBeUndefined();
    expect(config.LAIMON_ID_ISSUER).toBeUndefined();
  });

  it('treats empty optional settings as not set', () => {
    const config = getConfig({
      ...valid,
      ANTHROPIC_API_KEY: '',
      BOOTSTRAP_ADMIN_EMAIL: ' ',
      LAIMON_ID_ISSUER: '',
      LAIMON_ID_CLIENT_ID: '',
      LAIMON_ID_AUDIENCE: '',
    });
    expect(config.ANTHROPIC_API_KEY).toBeUndefined();
    expect(config.BOOTSTRAP_ADMIN_EMAIL).toBeUndefined();
    expect(config.LAIMON_ID_ISSUER).toBeUndefined();
    expect(laimonIdConfig(config)).toBeNull();
  });

  it('accepts a bootstrap admin', () => {
    const config = getConfig({ ...valid, BOOTSTRAP_ADMIN_EMAIL: 'boss@x.test' });
    expect(config.BOOTSTRAP_ADMIN_EMAIL).toBe('boss@x.test');
  });

  it('caches per env object', () => {
    const env = { ...valid };
    expect(getConfig(env)).toBe(getConfig(env));
  });

  it('names every invalid setting', () => {
    try {
      getConfig({
        SESSION_SECRET: 'short',
        DATABASE_URL: 'mysql://nope',
        BOOTSTRAP_ADMIN_EMAIL: 'not an email',
        LAIMON_ID_ISSUER: 'not a url',
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const settings = (error as ConfigError).problems.map((p) => p.setting).sort();
      expect(settings).toEqual([
        'BOOTSTRAP_ADMIN_EMAIL',
        'DATABASE_URL',
        'LAIMON_ID_ISSUER',
        'SESSION_SECRET',
      ]);
    }
  });

  it('requires DATABASE_URL', () => {
    expect(() => getConfig({ SESSION_SECRET: 'x'.repeat(32) })).toThrow(ConfigError);
  });
});

describe('laimonIdConfig', () => {
  it('returns issuer, client id and audience (default: the client id)', () => {
    const config = getConfig({
      ...valid,
      LAIMON_ID_ISSUER: 'https://id.example.com',
      LAIMON_ID_CLIENT_ID: 'client-1',
    });
    expect(laimonIdConfig(config)).toEqual({
      issuer: 'https://id.example.com',
      clientId: 'client-1',
      audience: 'client-1',
    });
  });

  it('uses an explicit audience', () => {
    const config = getConfig({
      ...valid,
      LAIMON_ID_ISSUER: 'https://id.example.com',
      LAIMON_ID_CLIENT_ID: 'client-1',
      LAIMON_ID_AUDIENCE: 'aud-1',
    });
    expect(laimonIdConfig(config)?.audience).toBe('aud-1');
  });

  it('is null when the client id is missing', () => {
    const config = getConfig({ ...valid, LAIMON_ID_ISSUER: 'https://id.example.com' });
    expect(laimonIdConfig(config)).toBeNull();
  });
});

describe('ANTHROPIC_API_KEY', () => {
  const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

  it('AC1: the key is only ever a secret: not a plain var, typed as a secret, empty in .env.example, optional at startup', () => {
    const wrangler = read('wrangler.jsonc');
    const vars = /"vars"\s*:\s*\{([\s\S]*?)\n {2}\}/.exec(wrangler)?.[1] ?? '';
    expect(vars).toContain('LAIMON_MODEL');
    expect(vars).not.toContain('ANTHROPIC_API_KEY');
    expect(read('src/env.d.ts')).toMatch(/HedgileSecrets[\s\S]*ANTHROPIC_API_KEY\?: string/);
    expect(read('.env.example')).toMatch(/^ANTHROPIC_API_KEY=$/m);
    expect(Object.keys(SECRETS)).toContain('ANTHROPIC_API_KEY');
    // a missing or empty key starts the app with Laimon off, it does not fail startup
    expect(getConfig({ ...valid }).ANTHROPIC_API_KEY).toBeUndefined();
    expect(getConfig({ ...valid, ANTHROPIC_API_KEY: '' }).ANTHROPIC_API_KEY).toBeUndefined();
    expect(getConfig({ ...valid, ANTHROPIC_API_KEY: 'sk-x' }).ANTHROPIC_API_KEY).toBe('sk-x');
  });
});
