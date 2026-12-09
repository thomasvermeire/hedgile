import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate } from '../ui/format';
import { PageHeader } from '../ui/PageHeader';
import { api, type FieldErrors } from '../web/api';
import type { ReadingRule } from './rules';

export interface ReadingRulesView {
  rules: ReadingRule[];
  kinds: { id: string; label: string }[];
  vendors: { id: string; name: string }[];
  isAdmin: boolean;
}

interface Props extends ReadingRulesView {
  /** Called after a change was saved, so the page loads the rules again. */
  onChanged: () => void;
}

interface Draft {
  kind: string;
  partnerId: string;
  instruction: string;
  example: string;
}

const emptyDraft = (kind: string): Draft => ({ kind, partnerId: '', instruction: '', example: '' });

/**
 * Settings > Document reading: the rules the team taught about how documents are read. Everyone in the
 * organisation can read them; adding (from here), editing and turning rules off are for admins, like every
 * Settings write. Members teach rules from the draft page instead.
 */
export function ReadingRulesPage({ rules, kinds, vendors, isAdmin, onChanged }: Props) {
  const [kindFilter, setKindFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft(kinds[0]?.id ?? ''));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  const kindLabel = (id: string) => kinds.find((k) => k.id === id)?.label ?? id;
  const shown = rules.filter((r) => !kindFilter || r.kind === kindFilter);

  async function save(run: () => Promise<{ ok: true } | { ok: false; errors: FieldErrors }>) {
    setBusy(true);
    setErrors({});
    try {
      const result = await run();
      if (!result.ok) {
        setErrors(result.errors);
        return;
      }
      setAdding(false);
      setEditing(null);
      onChanged();
    } catch {
      setErrors({ instruction: 'The rule could not be saved right now' });
    } finally {
      setBusy(false);
    }
  }

  const add = () =>
    save(() =>
      api.post('/reading-rules', {
        kind: draft.kind,
        instruction: draft.instruction,
        example: draft.example,
        partnerId: draft.partnerId || null,
      })
    );
  const edit = (id: string) =>
    save(() =>
      api.put(`/reading-rules/${encodeURIComponent(id)}`, {
        instruction: draft.instruction,
        example: draft.example,
        partnerId: draft.partnerId || null,
      })
    );
  const toggle = (rule: ReadingRule) =>
    save(() => api.put(`/reading-rules/${encodeURIComponent(rule.id)}`, { active: !rule.active }));

  function form(onSave: () => void, withKind: boolean) {
    return (
      <div className="panel-form reading-rules__form">
        {withKind && (
          <label>
            Document kind
            <select
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value })}
            >
              {kinds.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Vendor
          <select
            value={draft.partnerId}
            onChange={(e) => setDraft({ ...draft, partnerId: e.target.value })}
          >
            <option value="">Every vendor</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        {errors.partnerId && <p className="field__error">{errors.partnerId}</p>}
        <label>
          Rule
          <textarea
            rows={2}
            value={draft.instruction}
            placeholder="e.g. Our contract number is the buyer's reference"
            onChange={(e) => setDraft({ ...draft, instruction: e.target.value })}
          />
        </label>
        {errors.instruction && <p className="field__error">{errors.instruction}</p>}
        <label>
          Example (optional, an illustration only)
          <input
            value={draft.example}
            onChange={(e) => setDraft({ ...draft, example: e.target.value })}
          />
        </label>
        {errors.kind && <p className="field__error">{errors.kind}</p>}
        <div className="form-actions">
          <button type="button" className="button button--primary" disabled={busy} onClick={onSave}>
            Save rule
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              setAdding(false);
              setEditing(null);
              setErrors({});
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="reading-rules">
      <PageHeader
        eyebrow="Settings"
        title="Document reading"
        action={
          isAdmin ? (
            <button
              type="button"
              className="button button--primary"
              onClick={() => {
                setDraft(emptyDraft(kindFilter || (kinds[0]?.id ?? '')));
                setEditing(null);
                setAdding(true);
              }}
            >
              Add rule
            </button>
          ) : undefined
        }
      >
        How Claude and Laimon read your documents. A rule is a short instruction for one kind of
        document, for every vendor or for one. Values always come from the document being read.
      </PageHeader>
      {!isAdmin && (
        <p className="muted">
          Only an admin can change rules here. You can teach a rule from the page of a draft.
        </p>
      )}
      {adding && form(() => void add(), true)}
      <label className="reading-rules__filter">
        Show
        <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
          <option value="">All document kinds</option>
          {kinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      {shown.length === 0 ? (
        <p className="muted">
          No rules yet. Teach one from the page of a draft, or ask Claude to add one.
        </p>
      ) : (
        <table className="reading-rules__table">
          <thead>
            <tr>
              <th scope="col">Rule</th>
              <th scope="col">Document kind</th>
              <th scope="col">Vendor</th>
              <th scope="col">Taught by</th>
              <th scope="col">Status</th>
              <th scope="col" />
            </tr>
          </thead>
          <tbody>
            {shown.map((rule) => (
              <tr key={rule.id} className={rule.active ? undefined : 'reading-rules__off'}>
                <td>
                  {editing === rule.id ? (
                    form(() => void edit(rule.id), false)
                  ) : (
                    <>
                      <strong>{rule.instruction}</strong>
                      {rule.example && (
                        <span className="muted">
                          {' '}
                          Example, an illustration only: {rule.example}
                        </span>
                      )}
                    </>
                  )}
                </td>
                <td>{kindLabel(rule.kind)}</td>
                <td>{rule.partnerName ?? 'Every vendor'}</td>
                <td>
                  {rule.author ?? 'Unknown'} · {formatDate(rule.createdAt)}
                  {rule.sourceDraftId && (
                    <>
                      {' · from '}
                      <Link to={`/laimon/drafts/${encodeURIComponent(rule.sourceDraftId)}`}>
                        the document
                      </Link>
                    </>
                  )}
                </td>
                <td>{rule.active ? 'On' : 'Off'}</td>
                <td>
                  {isAdmin && editing !== rule.id && (
                    <>
                      <button
                        type="button"
                        className="button"
                        aria-label={`Edit rule ${rule.instruction}`}
                        disabled={busy}
                        onClick={() => {
                          setDraft({
                            kind: rule.kind,
                            partnerId: rule.partnerId ?? '',
                            instruction: rule.instruction,
                            example: rule.example ?? '',
                          });
                          setAdding(false);
                          setEditing(rule.id);
                        }}
                      >
                        Edit
                      </button>{' '}
                      <button
                        type="button"
                        className="button"
                        aria-label={`${rule.active ? 'Turn off' : 'Turn on'} rule ${rule.instruction}`}
                        disabled={busy}
                        onClick={() => void toggle(rule)}
                      >
                        {rule.active ? 'Turn off' : 'Turn on'}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
