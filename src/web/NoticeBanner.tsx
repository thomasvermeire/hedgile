import { dismissAllNotices, dismissNotice, useNotices } from './notices';

/**
 * What the last actions could not finish (src/notices), on every page: what is missing and why, so the
 * cause is known at once instead of only in the Worker log.
 */
export function NoticeBanner() {
  const notices = useNotices();
  if (notices.length === 0) return null;
  return (
    <section className="notice-banner" role="alert" aria-label="Not finished">
      <div className="notice-banner__head">
        <strong>Not everything was finished</strong>
        {notices.length > 1 ? (
          <button type="button" className="notice-banner__close" onClick={dismissAllNotices}>
            Dismiss all
          </button>
        ) : null}
      </div>
      <ul className="notice-banner__list">
        {notices.map((n) => (
          <li key={n.id} className={`notice-banner__item notice-banner__item--${n.level}`}>
            <div>
              <p className="notice-banner__title">{n.title}</p>
              <p className="notice-banner__cause">{n.cause}</p>
              {n.technical ? (
                <details className="notice-banner__technical">
                  <summary>Technical detail</summary>
                  <code>{n.technical}</code>
                </details>
              ) : null}
            </div>
            <button
              type="button"
              className="notice-banner__close"
              aria-label={`Dismiss: ${n.title}`}
              onClick={() => dismissNotice(n.id)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
