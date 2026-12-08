import { useSearchParams } from 'react-router';
import { AuthCard } from '../ui/AuthCard';

export const handle = { title: 'Signed out · Hedgile' };

const messages = {
  'no-access': {
    title: 'No access yet',
    text: 'You signed in with LaimonID, but you have not been invited to an organisation in Hedgile. Ask an admin to invite your email address, then sign in again.',
  },
  disabled: {
    title: 'Your access is switched off',
    text: 'An admin has disabled your access to Hedgile. Your records are kept. Ask an admin of your organisation to enable you again.',
  },
  error: {
    title: 'Sign-in did not work',
    text: 'Something went wrong while signing in with LaimonID. Try again; if it keeps happening, tell the person who runs Hedgile.',
  },
  default: {
    title: 'You are signed out',
    text: 'You have been signed out of Hedgile.',
  },
} as const;

export default function SignedOut() {
  const [params] = useSearchParams();
  const reason = params.get('reason');
  const message =
    reason === 'no-access' || reason === 'error' || reason === 'disabled'
      ? messages[reason]
      : messages.default;
  return (
    <AuthCard title={message.title}>
      <p>{message.text}</p>
      <a className="button button--primary" href="/auth/login">
        Sign in with LaimonID
      </a>
    </AuthCard>
  );
}
