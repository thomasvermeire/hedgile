import { useState, type ReactNode } from 'react';
import {
  pricingKindLabels,
  qpEventLabels,
  qpEvents,
  qpRuleLabels,
  qpRules,
} from '../contracts/contracts';
import { pricingRowTitle } from '../contracts/form-view';
import { Select } from '../deliveries/ProcessPages';
import { Field } from '../ui/Field';
import type { ConfirmOptions } from './ConfirmDocumentFields';
import { finalLineMessage, metalsWithoutFinal, type PricingDraftLine } from './contract-draft';
import { clearUnusedQp, qpInputsFor, qpSentence } from './qp-sentence';
import { PencilButton, ReviewRow, useKeyedRows, type ReviewEnv, type Values } from './ReviewLine';

/** A pricing line as the screen keeps it: the draft's line and the reference it was matched to. */
export type PricingLine = {
  referenceId: string;
  reference: string;
  kind: string;
  payablePct: string;
  qpRule: string;
  qpN: string;
  qpOffset: string;
  qpMonth: string;
  qpEvent: string;
};

export function pricingLineOf(line: PricingDraftLine, referenceId: string): PricingLine {
  return { ...line, referenceId };
}

const FIELDS = ['payablePct', 'qpRule', 'qpN', 'qpOffset', 'qpMonth', 'qpEvent'] as const;
const ROW_FIELDS = ['metalReferenceId', 'metal', 'kind', ...FIELDS];
const fieldOf = (name: string) => name.split('.').pop() ?? name;

/** The inputs of an open pricing line: only what the quotational period rule needs, and how it reads. */
function PricingEdit({
  values,
  nameOf,
  errorOf,
  kindError,
}: {
  values: Values;
  nameOf: (field: string) => string;
  errorOf: (field: string) => string | undefined;
  kindError: string | undefined;
}) {
  const [now, setNow] = useState<Values>(values);
  const used = qpInputsFor(now.qpRule);
  const sentence = qpSentence(now);
  return (
    <div
      className="rv-pricing-edit"
      onChange={(event) => {
        const target = event.target as HTMLInputElement;
        const field = fieldOf(target.name);
        if ((FIELDS as readonly string[]).includes(field)) {
          setNow((prev) => ({ ...prev, [field]: target.value }));
        }
      }}
    >
      <div className="rv-line__inputs">
        <Field
          label="Payable %"
          name={nameOf('payablePct')}
          defaultValue={now.payablePct}
          error={errorOf('payablePct')}
        />
        <Select
          label="Quotational period"
          name={nameOf('qpRule')}
          defaultValue={now.qpRule ?? ''}
          error={errorOf('qpRule')}
          options={qpRules.map((r) => ({ value: r, label: qpRuleLabels[r] }))}
        />
        {used.n && (
          <Field
            label="Days (n)"
            name={nameOf('qpN')}
            defaultValue={now.qpN}
            error={errorOf('qpN')}
          />
        )}
        {used.offset && (
          <Field
            label="Months after (M+)"
            name={nameOf('qpOffset')}
            defaultValue={now.qpOffset}
            error={errorOf('qpOffset')}
          />
        )}
        {used.event && (
          <Select
            label="Month follows event"
            name={nameOf('qpEvent')}
            defaultValue={now.qpEvent ?? ''}
            error={errorOf('qpEvent')}
            options={qpEvents.map((e) => ({ value: e, label: qpEventLabels[e] }))}
          />
        )}
        {used.month && (
          <Field
            label="Month (YYYY-MM)"
            name={nameOf('qpMonth')}
            defaultValue={now.qpMonth}
            error={errorOf('qpMonth')}
          />
        )}
      </div>
      <p className="rv-reads">
        Reads as: <strong>{sentence || 'choose a quotational period'}</strong>
      </p>
      {kindError && (
        <p className="field__error" role="alert">
          {kindError}
        </p>
      )}
    </div>
  );
}

/**
 * The Metal pricing conditions section of the Pricing conditions tab: one card per payable metal, its
 * reference in the header (read-only, a pencil opens it), and its final and optional provisional line
 * as rows of one table. A final line is required (no remove button); a metal has at most one
 * provisional line.
 */
export function MetalPricingSection({
  env,
  options,
  lines,
  pillFor,
}: {
  env: ReviewEnv;
  options: ConfirmOptions;
  lines: readonly PricingLine[];
  /** The one source pill of a metal's card. */
  pillFor: (metal: string) => ReactNode;
}) {
  const { rows, add, remove, patch } = useKeyedRows<PricingLine>(lines);
  const metalOf = (referenceId: string) =>
    options.references.find((r) => r.id === referenceId)?.metal ?? '';

  // One card per metal; a line whose reference matched nothing waits in a card of its printed reference
  const groups: { id: string; metal: string; rows: typeof rows }[] = [];
  for (const row of rows) {
    const metal = metalOf(row.line.referenceId);
    const id = metal ? `metal:${metal}` : `printed:${row.line.reference || `new-${row.key}`}`;
    const group = groups.find((g) => g.id === id);
    if (group) group.rows.push(row);
    else groups.push({ id, metal, rows: [row] });
  }
  const missingFinal = metalsWithoutFinal(
    rows.map((r) => ({ metal: metalOf(r.line.referenceId), kind: r.line.kind }))
  );
  const blank = (over: Partial<PricingLine>): PricingLine => ({
    referenceId: '',
    reference: '',
    kind: 'final',
    payablePct: '',
    qpRule: 'first_n_business_days',
    qpN: '',
    qpOffset: '',
    qpMonth: '',
    qpEvent: '',
    ...over,
  });

  return (
    <section className="rv-section" aria-label="Metal pricing conditions">
      <h2 className="rv-section__title">Metal pricing conditions</h2>
      <p className="muted">
        One card per payable metal. Each needs a final line; a provisional line (it prices the
        provisional invoice) is optional.
      </p>
      {(env.error('pricing', 'items.0.pricing') || missingFinal.length > 0) && (
        <p className="field__error" role="alert">
          {env.error('pricing', 'items.0.pricing') ?? finalLineMessage(missingFinal)}
        </p>
      )}
      {groups.length === 0 && <p className="muted rv-empty">No payable metals yet.</p>}
      {groups.map((group) => {
        const first = group.rows[0]!;
        const final = group.rows.find((r) => r.line.kind === 'final');
        const provisional = group.rows.find((r) => r.line.kind === 'provisional');
        const reference = options.references.find((r) => r.id === first.line.referenceId) ?? null;
        const name = group.metal || first.line.reference || 'New metal';
        const referenceErrors = group.rows.flatMap((r) => {
          const n = rows.indexOf(r);
          return [env.error(`items.0.pricing.${n}.metalReferenceId`)];
        });
        return (
          <MetalCard
            key={group.id}
            title={pricingRowTitle(reference)}
            printed={first.line.reference}
            referenceId={first.line.referenceId}
            options={options}
            error={referenceErrors.find(Boolean)}
            pill={pillFor(name)}
            onReference={(referenceId) => group.rows.forEach((r) => patch(r.key, { referenceId }))}
          >
            <table className="rv-table">
              <thead>
                <tr>
                  <th scope="col">Line</th>
                  <th scope="col">Payable %</th>
                  <th scope="col">Quotational period</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {[...group.rows]
                  .sort((a, b) => (a.line.kind === 'final' ? -1 : b.line.kind === 'final' ? 1 : 0))
                  .map((row) => {
                    const n = rows.indexOf(row);
                    const label = `${pricingKindLabels[row.line.kind as 'final'] ?? row.line.kind} ${name} line`;
                    const errorOf = (field: string) => env.error(`items.0.pricing.${n}.${field}`);
                    return (
                      <ReviewRow
                        key={row.key}
                        prefix="pricing"
                        index={n}
                        fields={ROW_FIELDS}
                        initial={row.line}
                        fresh={row.fresh}
                        openAtStart={false}
                        errorKeys={FIELDS.map((f) => `items.0.pricing.${n}.${f}`)}
                        label={label}
                        columns={4}
                        removable={row.line.kind !== 'final'}
                        overrides={{
                          metalReferenceId: row.line.referenceId,
                          metal: metalOf(row.line.referenceId),
                          kind: row.line.kind,
                        }}
                        normalise={(v) => clearUnusedQp(v)}
                        cells={(v) => [
                          pricingKindLabels[v.kind as 'final'] ?? v.kind,
                          v.payablePct ? `${v.payablePct}%` : '—',
                          qpSentence(v) || 'Not set',
                        ]}
                        edit={(v, nameOf) => (
                          <PricingEdit
                            values={v}
                            nameOf={nameOf}
                            errorOf={errorOf}
                            kindError={env.error(
                              `items.0.pricing.${n}.kind`,
                              `items.0.pricing.${n}`
                            )}
                          />
                        )}
                        onRemove={() => remove(row.key)}
                        onSaved={(v) =>
                          patch(row.key, Object.fromEntries(FIELDS.map((f) => [f, v[f] ?? ''])))
                        }
                      />
                    );
                  })}
              </tbody>
            </table>
            <div className="rv-card__add">
              {!final && (
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    add(
                      blank({
                        referenceId: first.line.referenceId,
                        reference: first.line.reference,
                      })
                    )
                  }
                >
                  + Add final line
                </button>
              )}
              {!provisional && (
                <button
                  type="button"
                  className="button"
                  onClick={() =>
                    add(
                      blank({
                        kind: 'provisional',
                        referenceId: first.line.referenceId,
                        reference: first.line.reference,
                        payablePct: final?.line.payablePct ?? '',
                        qpOffset: '0',
                      })
                    )
                  }
                >
                  + Add provisional line
                </button>
              )}
            </div>
          </MetalCard>
        );
      })}
      <div className="rv-card__add">
        <button type="button" className="button" onClick={() => add(blank({}))}>
          + Add metal
        </button>
      </div>
    </section>
  );
}

/** A metal's card: the reference in the header with a pencil; it opens by itself when there is none to show. */
function MetalCard({
  title,
  printed,
  referenceId,
  options,
  error,
  pill,
  onReference,
  children,
}: {
  title: string;
  printed: string;
  referenceId: string;
  options: ConfirmOptions;
  error: string | undefined;
  pill: ReactNode;
  onReference: (referenceId: string) => void;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(referenceId === '' || Boolean(error));
  const [choice, setChoice] = useState(referenceId);
  return (
    <section className="rv-card" aria-label={title}>
      <header className="rv-card__head">
        <div className="rv-card__titles">
          <h3>{title}</h3>
          {referenceId === '' && printed && (
            <p className="muted">The contract says “{printed}”: choose the matching reference.</p>
          )}
        </div>
        <div className="rv-card__tools">
          {!editing && (
            <PencilButton label={`reference of ${title}`} onClick={() => setEditing(true)} />
          )}
          {pill}
        </div>
      </header>
      {editing && (
        <div className="rv-card__reference">
          <Select
            label="Metal reference"
            name={`pricingReference.${title}`}
            defaultValue={choice}
            onChange={setChoice}
            error={error}
            options={options.references.map((r) => ({
              value: r.id,
              label: `${r.metal} · ${r.name}`,
            }))}
          />
          <div className="rv-line__actions">
            <button
              type="button"
              className="button"
              onClick={() => {
                setChoice(referenceId);
                setEditing(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button button--primary"
              onClick={() => {
                onReference(choice);
                setEditing(false);
              }}
            >
              Save
            </button>
          </div>
        </div>
      )}
      <div className="rv-card__body">{children}</div>
    </section>
  );
}
