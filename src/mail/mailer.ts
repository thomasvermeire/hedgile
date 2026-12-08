import { createLogger, type Logger } from '../utils/logger.js';

/** One message to one person. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * The seam to whatever sends email. Hedgile has no email provider yet, so the default
 * implementation only logs (recipient and subject, never the body) and says the message was not
 * sent; a real provider later implements this interface and nothing else changes.
 */
export interface Mailer {
  /** `sent` is false when the message was only logged. */
  send(message: MailMessage): Promise<{ sent: boolean }>;
}

export function createLoggingMailer(logger: Logger = createLogger('info')): Mailer {
  return {
    send(message) {
      logger.info('Email not sent (no email provider is configured)', {
        to: message.to,
        subject: message.subject,
      });
      return Promise.resolve({ sent: false });
    },
  };
}
