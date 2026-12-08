/** The Hedgile logo (the hedgile.com header logo, as in the design mock-ups), 44px high; 56px on the sign-in card. */
export function Brand({ large = false }: { large?: boolean }) {
  return (
    <div className={large ? 'brand brand--large' : 'brand'}>
      <img className="brand__logo" src="/hedgile-logo.png" alt="Hedgile" />
    </div>
  );
}
