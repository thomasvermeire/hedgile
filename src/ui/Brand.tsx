/** The Hedgile brand mark. Swap for the hedgile.com header logo image (alt "Hedgile", 44px high) once the file is added. */
export function Brand({ large = false }: { large?: boolean }) {
  return (
    <div className={large ? 'brand brand--large' : 'brand'}>
      <span className="brand__mark" aria-hidden="true">
        H
      </span>
      Hedgile
    </div>
  );
}
