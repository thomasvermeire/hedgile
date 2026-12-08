import { ArrowRight, Pencil, Plus } from 'lucide-react';
import { Fragment } from 'react';
import { Form, Link } from 'react-router';
import { Lock } from '../ui/Lock';
import { PageHeader } from '../ui/PageHeader';
import type { QualityStage } from './stages';

/** Active stages in their order; the last one wins ("Final if present, else Provisional, ..."). */
export function precedenceRule(active: QualityStage[]): string {
  const names = [...active].reverse().map((s) => s.name);
  const [first, ...rest] = names;
  if (first === undefined) return 'No stage is active.';
  return [`${first} if present`, ...rest.map((n) => `else ${n}`)].join(', ');
}

function bySortOrder(a: QualityStage, b: QualityStage) {
  return a.sortOrder - b.sortOrder || a.code.localeCompare(b.code);
}

function ToggleForm({ stage, busy }: { stage: QualityStage; busy: boolean }) {
  const active = stage.status === 'active';
  return (
    <Form method="post">
      <input type="hidden" name="intent" value={active ? 'deactivate' : 'activate'} />
      <input type="hidden" name="id" value={stage.id} />
      <button type="submit" className="button button--small" disabled={busy}>
        {active ? 'Deactivate' : 'Activate'}
      </button>
    </Form>
  );
}

function StageRow({
  stage,
  isAdmin,
  busy,
}: {
  stage: QualityStage;
  isAdmin: boolean;
  busy: boolean;
}) {
  return (
    <li className="stage-row">
      <span className="stage-code">{stage.code}</span>
      <div className="stage-row__body">
        <strong>{stage.name}</strong>
        {stage.description && <p className="muted">{stage.description}</p>}
      </div>
      {isAdmin && (
        <div className="stage-row__actions">
          <ToggleForm stage={stage} busy={busy} />
          <Link
            to={`?edit=${stage.id}`}
            className="icon-button"
            aria-label={`Edit ${stage.code} · ${stage.name}`}
            title={`Edit ${stage.code} · ${stage.name}`}
          >
            <Pencil aria-hidden="true" size={16} />
          </Link>
        </div>
      )}
    </li>
  );
}

/** The redesigned Quality stages page body: precedence card, active, inactive and later lists. */
export function QualityStagesView({
  stages,
  isAdmin,
  busy = false,
  error,
}: {
  stages: QualityStage[];
  isAdmin: boolean;
  busy?: boolean;
  error?: string | undefined;
}) {
  const sorted = [...stages].sort(bySortOrder);
  const active = sorted.filter((s) => s.status === 'active');
  const inactive = sorted.filter((s) => s.status === 'inactive');
  const later = sorted.filter((s) => s.status === 'locked');
  return (
    <>
      <PageHeader
        eyebrow="Settings"
        title="Quality stages"
        action={
          isAdmin && (
            <Link to="?new" className="button button--primary">
              <Plus aria-hidden="true" size={16} />
              New stage
            </Link>
          )
        }
      >
        The stages a lot&apos;s analysis can go through. The most final stage present decides the
        quality used.
      </PageHeader>
      {error && <p className="field__error">{error}</p>}

      <section className="panel-card" aria-label="Precedence">
        <h2>Precedence</h2>
        <ol className="precedence">
          {active.map((s, i) => {
            const top = i === active.length - 1;
            return (
              <Fragment key={s.id}>
                {i > 0 && (
                  <li aria-hidden="true" className="precedence__arrow">
                    <ArrowRight size={16} />
                  </li>
                )}
                <li
                  className={top ? 'precedence__step is-top' : 'precedence__step'}
                  aria-current={top ? 'true' : undefined}
                >
                  <span className="stage-code">{s.code}</span> {s.name}
                </li>
              </Fragment>
            );
          })}
        </ol>
        <p className="muted">{precedenceRule(active)}</p>
      </section>

      <section className="panel-card" aria-label="Active stages">
        <h2>Active</h2>
        {active.length === 0 ? (
          <p className="muted">No stage is active.</p>
        ) : (
          <ul className="stage-list">
            {active.map((s) => (
              <StageRow key={s.id} stage={s} isAdmin={isAdmin} busy={busy} />
            ))}
          </ul>
        )}
      </section>

      {inactive.length > 0 && (
        <section className="panel-card" aria-label="Inactive stages">
          <h2>Inactive</h2>
          <ul className="stage-list">
            {inactive.map((s) => (
              <StageRow key={s.id} stage={s} isAdmin={isAdmin} busy={busy} />
            ))}
          </ul>
        </section>
      )}

      <section className="panel-card panel-card--quiet" aria-label="Available later">
        <h2>Available later</h2>
        <ul className="stage-list stage-list--quiet">
          {later.map((s) => (
            <li key={s.id} className="stage-row">
              <span className="stage-code stage-code--quiet">{s.code}</span>
              <div className="stage-row__body">
                <strong>{s.name}</strong>
                {s.description && <p className="muted">{s.description}</p>}
              </div>
              <Lock label={`${s.code} is locked: not available yet`} />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
