import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Form, Link, useBlocker } from 'react-router';
import { qpRuleLabels, qpRules } from '../contracts/contracts';
import { ContractTabBar } from '../contracts/ContractTabBar';
import { errorTab, formTabs, tabsWithErrors } from '../contracts/form-view';
import { currencyOptions } from '../currencies/currencies';
import { Select, useTestMode } from '../deliveries/ProcessPages';
import { StatusChip } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { FormSection } from '../ui/FormTemplate';
import { PostingDateField } from '../ui/PostingDateField';
import { RecordPage, type RecordTab } from '../ui/RecordPage';
import { units } from '../units/units';
import { DraftFileDrop } from './DraftFileDrop';
import { LINE_ROWS, pickByName, prefillFor } from './confirm-form';
import { placed, type ConfirmOptions } from './ConfirmDocumentFields';
import type { DraftFields } from './kinds';
import {
  chipGlyph,
  chipText,
  contractSources,
  emptyRequired,
  pageLink,
  pageText,
  sourceCounts,
  sourceStatus,
  summaryText,
  type SourceStatus,
} from './review-mode';

type Errors = Partial<Record<string, string>>;

export interface ReviewDraft {
  id: string;
  status: 'draft' | 'confirmed' | 'discarded';
  filename: string;
  fields: DraftFields;
  hasFile: boolean;
}

/** The labels the side panel names a form field by. */
const LABELS: Record<string, string> = {
  partnerId: 'Vendor',
  externalNumber: 'Contract number (the vendor’s)',
  startDate: 'Start date',
  endDate: 'End date',
  deliveryDate: 'Delivery date',
  currency: 'Currency',
  materialId: 'Material',
  quantity: 'Quantity',
  unit: 'Unit',
  pricing: 'Pricing conditions',
};

/** The source chip of a field: a button, with a glyph and a text so colour is never the only signal. */
function SourceChip({
  status,
  text,
  label,
  selected,
  onSelect,
}: {
  status: SourceStatus;
  text: string;
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={`rv-chip rv-chip--${status}`}
      aria-pressed={selected}
      aria-label={`Source of ${label}: ${text}`}
      onClick={onSelect}
    >
      <span aria-hidden="true" className="rv-chip__glyph">
        {chipGlyph[status]}
      </span>
      {text}
    </button>
  );
}

interface ReviewProps {
  draft: ReviewDraft;
  /** Field name -> label of the draft's kind, in reading order. */
  fieldLabels: Record<string, string>;
  options: ConfirmOptions;
  errors: Errors;
  busy: boolean;
  /** Called after a PDF was attached or replaced. */
  onFileAttached: () => void;
}

/**
 * A purchase contract draft in review mode: the new-contract screen (same tabs and sections) filled
 * from what Laimon read, a source chip beside each field, a side panel with the quoted passage on
 * demand, and a bar that confirms or discards. Nothing is saved until Confirm: the form posts to the
 * route action, which calls the confirm API with `confirmBody`.
 */
export function ContractReview({
  draft,
  fieldLabels,
  options,
  errors,
  busy,
  onFileAttached,
}: ReviewProps) {
  const open = draft.status === 'draft';
  const testMode = useTestMode();
  const formRef = useRef<HTMLFormElement>(null);
  const leaving = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());
  const [toFill, setToFill] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [tab, setTab] = useState<string>(() => firstErrorTab(errors) ?? 'details');
  const [seenErrors, setSeenErrors] = useState(errors);
  const titleId = useId();

  if (seenErrors !== errors) {
    setSeenErrors(errors);
    const first = firstErrorTab(errors);
    if (first) setTab(first);
  }

  const recompute = useCallback(() => {
    if (formRef.current) setToFill(emptyRequired(new FormData(formRef.current)));
  }, []);
  useEffect(recompute, [recompute]);
  // A failed save keeps the person on the page: leaving is guarded again
  useEffect(() => {
    leaving.current = false;
  }, [errors]);

  const guard = dirty && open;
  const blocker = useBlocker(
    useCallback(
      ({
        currentLocation,
        nextLocation,
      }: {
        currentLocation: { pathname: string; search: string };
        nextLocation: { pathname: string; search: string };
      }) =>
        guard &&
        !leaving.current &&
        currentLocation.pathname + currentLocation.search !==
          nextLocation.pathname + nextLocation.search,
      [guard]
    )
  );
  useEffect(() => {
    if (!guard) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [guard]);

  // What each form field starts with, and how sure Laimon is about it
  const first = prefillFor('purchase_contract', draft.fields);
  const match = options.vendorMatch;
  const material = pickByName(options.materials, draft.fields.material?.value, (m) => m.name);
  const starts: Record<string, string> = {
    partnerId: match?.status === 'matched' ? match.partner.id : '',
    externalNumber: first.externalNumber ?? '',
    startDate: first.startDate ?? '',
    endDate: first.endDate ?? '',
    deliveryDate: first.deliveryDate ?? '',
    currency: first.currency || 'USD',
    materialId: material?.id ?? '',
    quantity: first.quantity ?? '',
    unit: first.unit ?? '',
  };
  const statusOf = (name: string): SourceStatus => {
    const field = draft.fields[contractSources[name] ?? ''];
    // A value that read fine but could not be placed in the form (no vendor or material to link, a
    // date or unit that is not in the expected shape) is something to check, not to trust
    const placedEmpty = name in starts && starts[name] === '' && name !== 'externalNumber';
    return sourceStatus(field, { ambiguous: placedEmpty });
  };
  const chipNames = Object.keys(contractSources);
  const statuses = Object.fromEntries(chipNames.map((n) => [n, statusOf(n)])) as Record<
    string,
    SourceStatus
  >;
  // One draft field can feed several form fields (the quantity and its unit): it is counted once, and
  // it stops counting when the person changes any of them
  const toCheck = new Set(
    chipNames
      .filter((n) => statuses[n] === 'check')
      .filter(
        (n) => !chipNames.some((o) => contractSources[o] === contractSources[n] && edited.has(o))
      )
      .map((n) => contractSources[n])
  ).size;
  const counts = sourceCounts(draft.fields);

  const chip = (name: string): ReactNode => (
    <SourceChip
      status={statuses[name] ?? 'missing'}
      text={chipText(statuses[name] ?? 'missing', draft.fields[contractSources[name] ?? ''])}
      label={LABELS[name] ?? name}
      selected={selected === name}
      onSelect={() => setSelected(name)}
    />
  );

  /** One field with its chip: the label, the chip, the control and the error. */
  const slot = (
    name: string,
    label: string,
    control: (props: { id: string; className: string; invalid: boolean }) => ReactNode
  ) => (
    <ReviewSlot
      key={name}
      name={name}
      label={label}
      status={statuses[name]}
      chip={chip(name)}
      selected={selected === name}
      error={
        errors[name] ??
        (name === 'materialId' || name === 'quantity' || name === 'unit'
          ? errors[`items.0.${name}`]
          : undefined)
      }
      control={control}
    />
  );

  const input = (name: string, label: string, type = 'text') =>
    slot(name, label, ({ id, className, invalid }) => (
      <input
        id={id}
        name={name}
        type={type}
        className={className}
        defaultValue={starts[name] ?? ''}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
      />
    ));
  const select = (
    name: string,
    label: string,
    choices: { value: string; label: string }[],
    blank = 'Choose…'
  ) =>
    slot(name, label, ({ id, className, invalid }) => (
      <select
        id={id}
        name={name}
        className={className}
        defaultValue={starts[name] ?? ''}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? `${id}-error` : undefined}
      >
        <option value="">{blank}</option>
        {choices.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    ));
  const plain = (name: string, label: string) => (
    <Field label={label} name={name} error={errors[name]} />
  );

  const vendorName = draft.fields.vendor?.value ?? '';
  const tabs: RecordTab[] = formTabs.map((t) => ({
    id: t.id,
    label: t.label,
    hasError: tabsWithErrors(errors).has(t.id),
  }));
  const unplaced = Object.entries(errors).filter(
    ([key, message]) =>
      message && !placed.purchase_contract.test(key) && key !== 'form' && key !== 'file'
  );

  function panel(id: string): ReactNode {
    switch (id) {
      case 'details':
        return (
          <>
            <FormSection
              title="Parties and period"
              subtitle="Who the contract is with and when it runs."
              columns={3}
            >
              {select(
                'partnerId',
                'Vendor',
                options.vendors.map((p) => ({ value: p.id, label: `${p.number} · ${p.name}` }))
              )}
              {input('externalNumber', 'Contract number (the vendor’s)')}
              {plain('counterpartyReference', 'Their reference')}
              <PostingDateField testMode={testMode} error={errors.postingDate} />
              {input('startDate', 'Start date', 'date')}
              {input('endDate', 'End date', 'date')}
              {input('deliveryDate', 'Delivery date', 'date')}
              {match?.status === 'matched' && (
                <p className="draft__meta">
                  {match.partner.name} is the vendor Laimon linked to “{vendorName}”.
                </p>
              )}
              {match?.status === 'ambiguous' && (
                <p className="draft__meta">
                  “{vendorName}” fits several vendors (
                  {match.candidates.map((p) => p.name).join(', ')}). Choose one.
                </p>
              )}
              {match?.status === 'proposed' && (
                <p className="draft__meta">
                  “{vendorName}” is not a vendor yet. Add it under{' '}
                  <Link to="/master-data/vendors">Vendors</Link> and reload this page, or choose
                  another.
                </p>
              )}
            </FormSection>
            <FormSection
              title="Commercial terms"
              subtitle="Settlement currency, provisional invoicing and costs outside the per-WMT charges."
              columns={3}
            >
              {select(
                'currency',
                'Currency',
                currencyOptions.map((c) => ({ value: c.value, label: c.value })),
                'Choose…'
              )}
              {plain('provisionalPct', 'Provisional %')}
              {plain('fixedCosts', 'Fixed costs')}
              {plain('freightReimbursement', 'Freight reimbursement')}
            </FormSection>
          </>
        );
      case 'item':
        return (
          <>
            <FormSection
              title="Item"
              subtitle="The material bought and the agreed quantity."
              columns={3}
            >
              {select(
                'materialId',
                'Material',
                options.materials.map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` }))
              )}
              {input('quantity', 'Quantity')}
              {select(
                'unit',
                'Unit',
                units.map((u) => ({ value: u, label: u }))
              )}
              <Field
                label="Tolerance %"
                name="tolerancePct"
                error={errors['items.0.tolerancePct'] ?? errors.tolerancePct}
              />
            </FormSection>
            <FormSection
              title="Quality"
              subtitle="Defaults from the material's typical analysis. Leave min and max empty for no limit."
              columns={1}
            >
              <p className="muted">
                The quality starts as the material’s typical analysis; set its min and max on the
                contract after the first save.
              </p>
            </FormSection>
          </>
        );
      case 'pricing-conditions':
        return (
          <FormSection
            title="Pricing conditions"
            subtitle="One line per payable metal. The quotational period (QP) decides which prices are averaged."
            aside={chip('pricing')}
            columns={1}
          >
            {draft.fields.priceBasis?.value && (
              <p className="muted">The contract prices: {draft.fields.priceBasis.value}</p>
            )}
            {errors['items.0.pricing'] && (
              <p className="field__error">{errors['items.0.pricing']}</p>
            )}
            {Array.from({ length: LINE_ROWS }, (_, n) => (
              <div className="form-row" key={n}>
                <Select
                  label="Metal reference"
                  name={`pricing.${n}.metalReferenceId`}
                  error={errors[`items.0.pricing.${n}.metalReferenceId`]}
                  options={options.references.map((r) => ({
                    value: r.id,
                    label: `${r.metal} · ${r.name}`,
                  }))}
                />
                <Field
                  label="Payable %"
                  name={`pricing.${n}.payablePct`}
                  error={errors[`items.0.pricing.${n}.payablePct`]}
                />
                <Select
                  label="Quotational period"
                  name={`pricing.${n}.qpRule`}
                  error={errors[`items.0.pricing.${n}.qpRule`]}
                  options={qpRules.map((r) => ({ value: r, label: qpRuleLabels[r] }))}
                />
                <Field
                  label="Days (n)"
                  name={`pricing.${n}.qpN`}
                  error={errors[`items.0.pricing.${n}.qpN`]}
                />
                <Field
                  label="Months after (M+)"
                  name={`pricing.${n}.qpOffset`}
                  error={errors[`items.0.pricing.${n}.qpOffset`]}
                />
                <Field
                  label="Month (YYYY-MM)"
                  name={`pricing.${n}.qpMonth`}
                  error={errors[`items.0.pricing.${n}.qpMonth`]}
                />
              </div>
            ))}
          </FormSection>
        );
      default:
        return (
          <FormSection
            title="Charges per WMT"
            subtitle="Deducted per wet metric tonne delivered."
            columns={1}
          >
            <p className="muted">
              Charges and delivery maximums per container type are added on the contract after the
              first save.
            </p>
          </FormSection>
        );
    }
  }

  return (
    <div className="rv">
      <section className="rv-banner" aria-label="Where this contract comes from">
        <div className="rv-banner__text">
          <p className="rv-banner__title">
            Laimon filled this contract from <strong>{draft.filename}</strong>
          </p>
          <p className="rv-banner__counts">
            {counts.read} read · {counts.check} to check · {counts.missing} not in PDF
          </p>
          {!draft.hasFile && (
            <p className="notice" role="status">
              Attach the PDF first: a record is created together with its document, so Confirm waits
              for the PDF.
            </p>
          )}
        </div>
        <div className="rv-banner__actions">
          {draft.hasFile && (
            <a className="button" href={pageLink(draft.id)} target="_blank" rel="noreferrer">
              Open PDF
            </a>
          )}
          {draft.hasFile && open && (
            <button
              type="button"
              className="button"
              aria-expanded={replacing}
              onClick={() => setReplacing((v) => !v)}
            >
              Replace PDF
            </button>
          )}
          <StatusChip tone="warning">Draft · not saved</StatusChip>
        </div>
      </section>
      {open && (!draft.hasFile || replacing) && (
        <DraftFileDrop
          draftId={draft.id}
          hasFile={draft.hasFile}
          fileName={draft.filename}
          onAttached={() => {
            setReplacing(false);
            onFileAttached();
          }}
        />
      )}
      {!open && <p className="notice">This draft was already {draft.status}.</p>}
      {errors.form && <p className="field__error">{errors.form}</p>}
      {errors.file && <p className="field__error">{errors.file}</p>}
      {unplaced.length > 0 && (
        <ul className="field__error" role="alert">
          {unplaced.map(([key, message]) => (
            <li key={key}>
              {key}: {message}
            </li>
          ))}
        </ul>
      )}
      <div className="rv-layout">
        <Form
          method="post"
          noValidate
          ref={formRef}
          className="contract-record rv-form"
          aria-label="Confirm this document"
          onChange={(event) => {
            setDirty(true);
            const name = (event.target as unknown as { name?: string }).name;
            if (name) setEdited((prev) => new Set(prev).add(name));
            recompute();
          }}
          onSubmit={() => {
            leaving.current = true;
          }}
        >
          <fieldset disabled={!open || busy} className="rv-fieldset">
            <input type="hidden" name="kind" value="purchase_contract" />
            <RecordPage
              breadcrumb={[
                { label: 'Process' },
                { label: 'Purchasing' },
                { label: 'Contracts', to: '/process/purchasing/contracts' },
                { label: 'New purchase contract' },
              ]}
              title="New purchase contract"
              status={<StatusChip>Draft</StatusChip>}
              listUrl="/process/purchasing/contracts"
              tabs={tabs}
              activeTab={tab}
              onTabChange={setTab}
              tabBar={
                <ContractTabBar formTabs={tabs} current={tab} onSelect={setTab} saved={false} />
              }
              hasErrors={tabs.some((t) => t.hasError)}
              panel={panel}
            />
            <div className="rv-bar">
              <p className="rv-bar__summary" role="status">
                {summaryText(toCheck, toFill.length)}
                {toFill.length > 0 && <span className="muted"> ({toFill.join(', ')})</span>}
              </p>
              <div className="rv-bar__actions">
                <button
                  type="button"
                  className="button"
                  disabled={!open}
                  onClick={() => setDiscarding(true)}
                >
                  Discard draft
                </button>
                <button
                  type="submit"
                  name="intent"
                  value="confirm"
                  className="button button--primary"
                  disabled={!open || !draft.hasFile}
                >
                  Confirm and save contract
                </button>
              </div>
            </div>
          </fieldset>
        </Form>
        <aside className="rv-side" aria-label="Source">
          <SourcePanel
            draft={draft}
            fieldLabels={fieldLabels}
            selected={selected}
            statuses={statuses}
            showAll={showAll}
            onToggleAll={() => setShowAll((v) => !v)}
          />
        </aside>
      </div>
      {discarding && (
        <div className="modal__backdrop">
          <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="modal">
            <h2 id={titleId}>Discard this draft?</h2>
            <p>What Laimon read and the attached PDF are removed. Nothing has been saved.</p>
            <Form
              method="post"
              onSubmit={() => {
                leaving.current = true;
              }}
            >
              <input type="hidden" name="intent" value="discard" />
              <div className="form-actions">
                <button type="submit" className="button button--primary" disabled={busy}>
                  Discard draft
                </button>
                <button type="button" className="button" onClick={() => setDiscarding(false)}>
                  Keep editing
                </button>
              </div>
            </Form>
          </div>
        </div>
      )}
      {blocker.state === 'blocked' && (
        <div className="modal__backdrop">
          <div role="alertdialog" aria-modal="true" aria-label="Leave this page?" className="modal">
            <h2>Leave this page?</h2>
            <p>
              You changed this draft and nothing is saved yet. If you leave, the changes are lost.
            </p>
            <div className="form-actions">
              <button type="button" className="button button--primary" onClick={blocker.reset}>
                Stay
              </button>
              <button type="button" className="button" onClick={blocker.proceed}>
                Leave without saving
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** The frame of one field in review mode: label, chip, the control and its error. */
function ReviewSlot({
  name,
  label,
  status,
  chip,
  selected,
  error,
  control,
}: {
  name: string;
  label: string;
  status: SourceStatus | undefined;
  chip: ReactNode;
  selected: boolean;
  error: string | undefined;
  control: (props: { id: string; className: string; invalid: boolean }) => ReactNode;
}) {
  const id = useId();
  return (
    <div
      className={`field form-field rv-field${selected ? ' rv-field--selected' : ''}`}
      data-field={name}
    >
      <div className="form-field__label">
        <label htmlFor={id}>{label}</label>
        {status && chip}
      </div>
      {control({
        id,
        className: status === 'missing' ? 'rv-input rv-input--missing' : 'rv-input',
        invalid: Boolean(error),
      })}
      {error && (
        <p className="field__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

function firstErrorTab(errors: Errors): string | null {
  const withErrors = Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([key]) => errorTab(key));
  return formTabs.find((t) => withErrors.includes(t.id))?.id ?? null;
}

/** The sticky side panel: the source of the selected field, or every source when asked. */
function SourcePanel({
  draft,
  fieldLabels,
  selected,
  statuses,
  showAll,
  onToggleAll,
}: {
  draft: ReviewDraft;
  fieldLabels: Record<string, string>;
  selected: string | null;
  statuses: Record<string, SourceStatus>;
  showAll: boolean;
  onToggleAll: () => void;
}) {
  const source = selected ? draft.fields[contractSources[selected] ?? ''] : undefined;
  const status = selected ? (statuses[selected] ?? 'missing') : 'missing';
  const page = source?.page ?? null;
  return (
    <div className="rv-panel">
      <h2>Source</h2>
      {selected ? (
        <div className="rv-panel__field">
          <p className="rv-panel__label">
            <strong>{LABELS[selected] ?? selected}</strong>{' '}
            <span className={`rv-chip rv-chip--${status}`}>
              <span aria-hidden="true" className="rv-chip__glyph">
                {chipGlyph[status]}
              </span>
              {chipText(status, source)}
            </span>
          </p>
          <p>
            Laimon read: <strong>{source?.value ?? 'nothing'}</strong>
          </p>
          {source?.evidence && (
            <blockquote className="rv-quote">
              <mark>{source.evidence}</mark>
            </blockquote>
          )}
          {status !== 'missing' && (
            <p className="muted">Confidence {Math.round((source?.confidence ?? 0) * 100)}%</p>
          )}
          <p className="muted">
            {draft.filename} · {status === 'missing' ? 'Searched all pages' : pageText(page)}
          </p>
          {draft.hasFile && (
            <a
              href={pageLink(draft.id, status === 'missing' ? null : page)}
              target="_blank"
              rel="noreferrer"
            >
              Open full PDF at this page
            </a>
          )}
        </div>
      ) : (
        <p className="muted">Select a source chip to see where Laimon read a value.</p>
      )}
      <button
        type="button"
        className="button rv-panel__toggle"
        aria-expanded={showAll}
        onClick={onToggleAll}
      >
        {showAll ? 'Hide all sources' : 'Show all sources'}
      </button>
      {showAll && (
        <ul className="rv-all" aria-label="Everything Laimon read">
          {Object.entries(fieldLabels).map(([name, label]) => {
            const field = draft.fields[name];
            return (
              <li key={name}>
                <strong>{label}</strong>
                <br />
                {field?.value ?? <span className="muted">not found</span>}
                {field?.value != null && (
                  <span className="muted">
                    {' '}
                    · {Math.round((field.confidence ?? 0) * 100)}% · {pageText(field.page)}
                  </span>
                )}
                {field?.evidence && <q className="rv-all__evidence">{field.evidence}</q>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
