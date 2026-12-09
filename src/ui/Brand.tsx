import { Link } from 'react-router';

/**
 * The Hedgile logo (the hedgile.com header logo, as in the design mock-ups), 44px high; 56px on the sign-in card.
 * With `to` it is a link (the sidebar logo goes to the home page); without it, a plain picture (the auth pages).
 */
export function Brand({ large = false, to }: { large?: boolean; to?: string }) {
  const className = large ? 'brand brand--large' : 'brand';
  const logo = <img className="brand__logo" src="/hedgile-logo.png" alt="Hedgile" />;
  if (to) {
    return (
      <Link to={to} className={`${className} brand--link`} aria-label="Go to the home page">
        {logo}
      </Link>
    );
  }
  return <div className={className}>{logo}</div>;
}
