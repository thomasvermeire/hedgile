// Recognisable secret values: none of them may ever appear in a response, a page or a log line.
export const SECRETS = {
  DATABASE_URL: 'postgresql://dbuser:SECRET-DB-PASSWORD-9f3a@db.example.test/hedgile',
  SESSION_SECRET: 'SECRET-SESSION-VALUE-0123456789abcdef',
  ANTHROPIC_API_KEY: 'sk-ant-SECRET-ANTHROPIC-KEY-7c21',
} as const;
