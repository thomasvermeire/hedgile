import type { MailMessage } from './mailer.js';

/**
 * The message that tells an invited person where to go. `appUrl` is the app's own origin
 * (app.hedgile.com in production, taken from the request).
 */
export function composeInvitation(input: {
  to: string;
  firstName?: string | null | undefined;
  organisationName: string;
  appUrl: string;
}): MailMessage {
  const greeting = input.firstName ? `Hello ${input.firstName},` : 'Hello,';
  return {
    to: input.to,
    subject: `You have been invited to Hedgile (${input.organisationName})`,
    text: [
      greeting,
      '',
      `You have been invited to join ${input.organisationName} in Hedgile.`,
      '',
      `Open ${input.appUrl} and sign in with LaimonID using this email address (${input.to}).`,
      '',
      'Hedgile',
    ].join('\n'),
  };
}
