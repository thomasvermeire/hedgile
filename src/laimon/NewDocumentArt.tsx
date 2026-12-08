/** The two floating document cards and the hedgehog of the New document drop zone (decorative). */
export function NewDocumentArt({ hungry }: { hungry: boolean }) {
  return (
    <div className="newdoc__art" aria-hidden="true">
      <div className="newdoc__paper newdoc__paper--l">
        <span className="newdoc__paper-kind newdoc__paper-kind--brand">CONTRACT</span>
        <span className="newdoc__paper-no">P118317</span>
        <span className="newdoc__line" />
        <span className="newdoc__line newdoc__line--70" />
        <span className="newdoc__line newdoc__line--85" />
        <span className="newdoc__paper-tag">Ni · Co</span>
      </div>
      <div className="newdoc__paper newdoc__paper--r">
        <span className="newdoc__paper-kind">CERTIFICATE</span>
        <span className="newdoc__paper-no">MM/52651</span>
        <span className="newdoc__line" />
        <span className="newdoc__line newdoc__line--60" />
        <span className="newdoc__paper-value">40.0 %</span>
      </div>
      <svg
        className={hungry ? 'newdoc__hog newdoc__hog--hungry' : 'newdoc__hog'}
        viewBox="0 0 200 170"
      >
        <g fill="#6b4f3a">
          <path d="M30 120 L14 96 L40 102 L26 70 L52 84 L48 48 L72 70 L80 32 L96 62 L112 28 L120 62 L140 34 L144 72 L168 52 L162 88 L190 80 L172 106 L194 118 L168 128 Z" />
        </g>
        <ellipse cx="102" cy="122" rx="72" ry="42" fill="#8a6a50" />
        <ellipse cx="116" cy="130" rx="52" ry="32" fill="#f2dcc2" />
        <circle className="newdoc__eye" cx="104" cy="118" r="6" fill="#1f2937" />
        <circle className="newdoc__eye" cx="138" cy="118" r="6" fill="#1f2937" />
        <circle cx="106" cy="116" r="2" fill="#ffffff" />
        <circle cx="140" cy="116" r="2" fill="#ffffff" />
        <ellipse cx="160" cy="134" rx="8" ry="6" fill="#1f2937" />
        <circle cx="96" cy="136" r="7" fill="#f4a6a0" opacity="0.6" />
        {hungry ? (
          <ellipse cx="128" cy="146" rx="12" ry="9" fill="#7a2e2e" />
        ) : (
          <path
            d="M118 144 Q128 152 138 144"
            stroke="#1f2937"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
        )}
      </svg>
    </div>
  );
}
