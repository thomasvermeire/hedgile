import { Fragment, useState } from 'react';
import { Form, Link, useNavigation } from 'react-router';
import { formatDate } from '../ui/format';
import { PageHeader } from '../ui/PageHeader';
import type { ParameterChange } from './registry';

export interface ParameterView {
  key: string;
  label: string;
  hint: string;
  unit: string;
  value: string;
  default: string;
  history: ParameterChange[];
}

function who(change: { userName: string | null; userEmail: string | null }): string {
  return change.userName ?? change.userEmail ?? 'Unknown user';
}

function withUnit(value: unknown, unit: string): string {
  return unit ? `${String(value)} ${unit}` : String(value);
}

/** The Parameters table: edits are kept in the page until one Save changes writes them all. */
export function ParametersPage({
  parameters,
  isAdmin,
  errors,
}: {
  parameters: ParameterView[];
  isAdmin: boolean;
  errors: Record<string, string>;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const busy = useNavigation().state !== 'idle';

  const changed = parameters.filter((p) => {
    const draft = drafts[p.key];
    return draft !== undefined && draft.trim() !== p.value;
  });
  const payload: Record<string, string> = {};
  for (const p of changed) payload[p.key] = (drafts[p.key] ?? '').trim();
  const count = changed.length;
  const dirty = (key: string) => changed.some((p) => p.key === key);

  return (
    <Form method="post" className="parameters-page">
      <input type="hidden" name="changes" value={JSON.stringify(payload)} />
      <PageHeader
        eyebrow="Settings"
        title="Parameters"
        action={
          isAdmin ? (
            <div className="parameters-actions">
              <span className="parameters-actions__count" role="status">
                {count === 0 ? '' : `${count} unsaved ${count === 1 ? 'change' : 'changes'}`}
              </span>
              <button
                type="button"
                className="button"
                disabled={count === 0 || busy}
                onClick={() => setDrafts({})}
              >
                Discard
              </button>
              <button
                type="submit"
                className="button button--primary"
                disabled={count === 0 || busy}
              >
                Save changes
              </button>
            </div>
          ) : undefined
        }
      >
        Thresholds the checks use. A value applies from the moment it is saved.
      </PageHeader>
      {!isAdmin && <p className="muted">Only an admin can change these values.</p>}
      <div className="parameters-card">
        <table className="parameters-table">
          <thead>
            <tr>
              <th scope="col">Parameter</th>
              <th scope="col">Value</th>
              <th scope="col">Default</th>
              <th scope="col">Last changed</th>
            </tr>
          </thead>
          <tbody>
            {parameters.map((p) => {
              const last = p.history[0];
              const isOpen = open[p.key] === true;
              const error = errors[p.key];
              const edited = dirty(p.key);
              return (
                <Fragment key={p.key}>
                  <tr
                    className={edited ? 'parameters-row parameters-row--edited' : 'parameters-row'}
                    data-edited={edited ? 'true' : undefined}
                  >
                    <th scope="row" className="parameters-row__name">
                      <strong>{p.label}</strong>
                      <span className="muted">{p.hint}</span>
                    </th>
                    <td>
                      <div
                        className={
                          edited ? 'parameters-field parameters-field--edited' : 'parameters-field'
                        }
                      >
                        <input
                          aria-label={p.label}
                          aria-invalid={error ? true : undefined}
                          value={drafts[p.key] ?? p.value}
                          disabled={!isAdmin}
                          onChange={(e) => setDrafts({ ...drafts, [p.key]: e.target.value })}
                        />
                        {p.unit && <span className="parameters-field__unit">{p.unit}</span>}
                      </div>
                      {error && (
                        <p role="alert" className="field__error">
                          {error}
                        </p>
                      )}
                    </td>
                    <td>{withUnit(p.default, p.unit)}</td>
                    <td>
                      <div>
                        {last ? `${formatDate(last.at)} · ${who(last)}` : 'Default, never changed'}
                      </div>
                      <button
                        type="button"
                        className="link-button"
                        aria-expanded={isOpen}
                        aria-controls={`history-${p.key}`}
                        onClick={() => setOpen({ ...open, [p.key]: !isOpen })}
                      >
                        {isOpen ? 'Hide history' : 'History'}
                      </button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="parameters-history-row">
                      <td colSpan={4} id={`history-${p.key}`}>
                        <ul className="parameters-history" aria-label={`${p.label} history`}>
                          {p.history.map((c) => (
                            <li key={c.id}>
                              {formatDate(c.at)} · {withUnit(c.oldValue, p.unit)} →{' '}
                              {withUnit(c.newValue, p.unit)} · {who(c)}
                            </li>
                          ))}
                          <li className="muted">Default · {withUnit(p.default, p.unit)}</li>
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Rounding and decimals are set under <Link to="/settings/units">Units of measure</Link>.
      </p>
    </Form>
  );
}
