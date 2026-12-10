import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Form, useBlocker } from 'react-router';
import { ContractTabBar } from '../contracts/ContractTabBar';
import { useTestMode } from '../deliveries/ProcessPages';
import { StatusChip } from '../ui/DataTable';
import { FormSection } from '../ui/FormTemplate';
import { PostingDateField } from '../ui/PostingDateField';
import { RecordPage, type RecordTab } from '../ui/RecordPage';
import { pickByName, prefillFor } from './confirm-form';
import { placed, type ConfirmOptions } from './ConfirmDocumentFields';
import { ContractFields, type ContractParts } from './ContractDraftFields';
import { parseAnalysisLines, parseChargeLines, parsePricingLines } from './contract-draft';
import { DraftFileDrop } from './DraftFileDrop';
import type { DraftFields, ExtractedField } from './kinds';
import {
  cardDef,
  cardSummary,
  chipGlyph,
  chipText,
  contractSources,
  emptyRequired,
  isCard,
  pageLink,
  pageText,
  pillText,
  sourceCounts,
  sourceOf,
  sourceStatus,
  summaryText,
  type CardSummary,
  type SourceStatus,
} from './review-mode';
import { NonMetalSection } from './ReviewCostsTab';
import { ItemTab } from './ReviewItemTab';
import { MetalPricingSection, pricingLineOf } from './ReviewPricingTab';
import { ReviewEnvProvider, SourcePill, type ReviewEnv } from './ReviewLine';

type Errors = Partial<Record<string, string>>;

export interface ReviewDraft {
  id: string;
  status: 'draft' | 'confirmed' | 'discarded';
  filename: string;
  fields: DraftFields;
  hasFile: boolean;
}

/** The labels the side panel and the chips name a field by. */
const LABELS: Record<string, string> = {
  partnerId: 'Vendor',
  ourReference: 'Our contract number',
  externalNumber: 'Their reference',
  startDate: 'Start date',
  endDate: 'End date',
  deliveryDate: 'Delivery date',
  expectedDeliveryMonth: 'Expected delivery month',
  expectedShipmentMonth: 'Expected shipment month',
  currency: 'Currency',
  provisionalPct: 'Provisional %',
  paymentDaysProvisional: 'Payment days, provisional invoice',
  paymentDaysFinal: 'Payment days, final invoice',
  materialId: 'Material',
  quantity: 'Quantity',
  unit: 'Unit',
  quantityBasis: 'Quantity basis',
  quantityBasisElement: 'Element of the contained metal',
  tolerancePct: 'Tolerance %',
  toleranceOption: 'Tolerance option holder',
  charges: 'Charges',
  pricing: 'Pricing conditions',
  analysis: 'Contractual analysis',
};

/**
 * The tabs of the review screen. The contract screen's own list (`formTabs`) has a fourth, Charges
 * and limits; here charges and costs belong to Pricing conditions and the limits to Item and quality.
 */
const reviewTabs = [
  { id: 'details', label: 'Details' },
  { id: 'item', label: 'Item and quality' },
  { id: 'pricing-conditions', label: 'Pricing conditions' },
] as const;

/** The block a repeated row (`charge.0.name`) belongs to, for the source chips. */
const rowBlocks: Record<string, string> = {
  charge: 'charges',
  pricing: 'pricing',
  analysis: 'analysis',
};

/** The tab that holds the field a server error is about. */
function tabOfError(key: string): string {
  if (key.startsWith('containerLimits')) return 'item';
  if (
    key.startsWith('charges') ||
    ['fixedCosts', 'freightReimbursement', 'freightReimbursementCap'].includes(key)
  )
    return 'pricing-conditions';
  if (key === 'pricing' || key.startsWith('items.0.pricing')) return 'pricing-conditions';
  if (key.startsWith('analysis') || key.startsWith('items.0.quality')) return 'item';
  if (key === 'items' || key.startsWith('items.')) return 'item';
  if (['materialId', 'quantity', 'unit', 'tolerancePct'].includes(key)) return 'item';
  return 'details';
}

function firstErrorTab(errors: Errors): string | null {
  const tabs = Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([key]) => tabOfError(key));
  return reviewTabs.find((t) => tabs.includes(t.id))?.id ?? null;
}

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
  /** Which rule shaped each value (by draft field name), shown with its source. */
  fieldRules?: Record<string, { id: string; instruction: string }>;
  /** A notice above the screen (a draft that was already confirmed, with its link). */
  notice?: ReactNode;
  /** Re-reading, reading rules, offers and corrections: they stay below the form. */
  below?: ReactNode;
  /** The Teach me box: the first thing in the side column, above the Source panel. */
  teach?: ReactNode;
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
  notice,
  below,
  teach,
  fieldRules = {},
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
  const [commits, setCommits] = useState(0);
  const [seenErrors, setSeenErrors] = useState(errors);
  const titleId = useId();

  if (seenErrors !== errors) {
    setSeenErrors(errors);
    const first = firstErrorTab(errors);
    if (first) setTab(first);
  }

  // Escape unselects the current source chip
  useEffect(() => {
    if (selected === null) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [selected]);

  const recompute = useCallback(() => {
    if (formRef.current) setToFill(emptyRequired(new FormData(formRef.current)));
  }, []);
  useEffect(recompute, [recompute, commits]);
  const onCommit = useCallback((names: string[]) => {
    setDirty(true);
    setEdited((prev) => new Set([...prev, ...names]));
    setCommits((n) => n + 1);
  }, []);
  // Opening another tab collapses the Source panel
  const changeTab = (id: string) => {
    setTab(id);
    setSelected(null);
    setShowAll(false);
  };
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
    materialId: material?.id ?? '',
    ...Object.fromEntries(Object.entries(first).map(([k, v]) => [k, v ?? ''])),
  };
  // Lines that could not be read, so the block needs a look whatever the confidence
  const unreadable: Record<string, boolean> = {
    charges: parseChargeLines(draft.fields.charges?.value).unreadable.length > 0,
    pricing: parsePricingLines(draft.fields.pricingLines?.value).unreadable.length > 0,
    analysis: parseAnalysisLines(draft.fields.contractualAnalysis?.value).unreadable.length > 0,
  };
  const chipNames = Object.keys(contractSources);
  const statusOf = (name: string): SourceStatus => {
    const source = sourceOf(draft.fields, name);
    // A value that read fine but could not be placed in the form (no vendor or material to link, a
    // date or unit that is not in the expected shape) is something to check, not to trust
    const placedEmpty = name in starts && starts[name] === '' && name !== 'externalNumber';
    return sourceStatus(source?.field, { ambiguous: placedEmpty || unreadable[name] === true });
  };
  const statuses = Object.fromEntries(chipNames.map((n) => [n, statusOf(n)])) as Record<
    string,
    SourceStatus
  >;
  // One draft field can feed several form fields (the quantity and its unit): it is counted once, and
  // it stops counting when the person changes any of them
  const sourceName = (n: string) => sourceOf(draft.fields, n)?.name ?? n;
  const toCheck = new Set(
    chipNames
      .filter((n) => statuses[n] === 'check')
      .filter((n) => !chipNames.some((o) => sourceName(o) === sourceName(n) && edited.has(o)))
      .map(sourceName)
  ).size;
  const counts = sourceCounts(draft.fields);

  const toggle = (key: string) => setSelected((current) => (current === key ? null : key));
  const summaryOf = (key: string): CardSummary | undefined => {
    const def = cardDef(key);
    return def ? cardSummary(draft.fields, def.names, (n) => statuses[n] ?? 'missing') : undefined;
  };
  /** The one source pill of a card (top right): the average confidence of its values. */
  const cardPill = (key: string): ReactNode => {
    const summary = summaryOf(key);
    const def = cardDef(key);
    if (!summary || !def) return null;
    return (
      <SourcePill
        status={summary.status}
        text={pillText(summary)}
        label={def.label}
        selected={selected === key}
        onSelect={() => toggle(key)}
      />
    );
  };
  const pricingLines = parsePricingLines(draft.fields.pricingLines?.value).lines.map((line) =>
    pricingLineOf(line, pickByName(options.references, line.reference, (r) => r.name)?.id ?? '')
  );
  const flagged = (names: readonly string[]) => names.some((n) => statuses[n] === 'check');
  const env: ReviewEnv = {
    errors,
    error: (...keys) => keys.map((key) => errors[key]).find(Boolean),
    onCommit,
  };

  const chip = (name: string): ReactNode => {
    const status = statuses[name];
    if (!status) return null;
    return (
      <SourceChip
        status={status}
        text={chipText(status, sourceOf(draft.fields, name)?.field)}
        label={LABELS[name] ?? name}
        selected={selected === name}
        onSelect={() => toggle(name)}
      />
    );
  };

  const hooks = {
    chip,
    inputClass: (name: string) =>
      statuses[name] === 'missing' ? 'rv-input rv-input--missing' : undefined,
    wrapperClass: (name: string) => (selected === name ? 'rv-field--selected' : undefined),
  };

  const tabs: RecordTab[] = reviewTabs.map((t) => ({
    id: t.id,
    label: t.label,
    hasError: Object.entries(errors).some(([key, message]) => message && tabOfError(key) === t.id),
  }));
  const unplaced = Object.entries(errors).filter(
    ([key, message]) =>
      message && !placed.purchase_contract.test(key) && key !== 'form' && key !== 'file'
  );
  const error = (...keys: string[]): string | undefined =>
    keys.map((key) => errors[key]).find(Boolean);

  function panels(parts: ContractParts, id: string): ReactNode {
    switch (id) {
      case 'details':
        return (
          <>
            <FormSection
              title="Parties and period"
              subtitle="Who the contract is with and when it runs."
              columns={3}
            >
              {parts.vendor}
              {parts.notices}
              {parts.refs}
              <PostingDateField testMode={testMode} error={errors.postingDate} />
              {parts.dates}
              {parts.months}
            </FormSection>
            <FormSection
              title="Commercial terms"
              subtitle="Settlement currency and provisional invoicing."
              columns={3}
            >
              {parts.currency}
              {parts.provisional}
              {parts.paymentTerms}
            </FormSection>
          </>
        );
      case 'item':
        return (
          <ItemTab
            env={env}
            options={options}
            starts={starts}
            flagged={flagged}
            analysis={parseAnalysisLines(draft.fields.contractualAnalysis?.value).lines}
            analysisFlagged={statuses.analysis === 'check'}
            pills={{ item: cardPill('card:item'), quality: cardPill('card:quality') }}
          />
        );
      case 'pricing-conditions':
        return (
          <>
            <MetalPricingSection
              env={env}
              options={options}
              lines={pricingLines}
              pillFor={(metal) => cardPill(`card:pricing:${metal}`)}
            />
            <NonMetalSection
              env={env}
              charges={parseChargeLines(draft.fields.charges?.value).lines}
              currency={starts.currency ?? ''}
              starts={starts}
              chargesPill={cardPill('card:charges')}
              costsPill={cardPill('card:costs')}
            />
          </>
        );
      default:
        return null;
    }
  }

  return (
    <div className="rv">
      {notice}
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
        <ReviewEnvProvider value={env}>
          <Form
            method="post"
            noValidate
            ref={formRef}
            className="contract-record rv-form"
            aria-label="Confirm this document"
            onChange={(event) => {
              setDirty(true);
              const name = (event.target as unknown as { name?: string }).name;
              if (name) {
                const block = rowBlocks[name.split('.')[0] ?? ''] ?? name;
                setEdited((prev) => new Set(prev).add(block));
              }
              recompute();
            }}
            onSubmit={() => {
              leaving.current = true;
            }}
          >
            <fieldset disabled={!open || busy} className="rv-fieldset">
              <input type="hidden" name="kind" value="purchase_contract" />
              <ContractFields
                fields={draft.fields}
                options={options}
                error={error}
                review={hooks}
                render={(parts) => (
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
                    onTabChange={changeTab}
                    tabBar={
                      <ContractTabBar
                        formTabs={tabs}
                        current={tab}
                        onSelect={changeTab}
                        saved={false}
                      />
                    }
                    hasErrors={tabs.some((t) => t.hasError)}
                    panel={(id) => panels(parts, id)}
                  />
                )}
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
        </ReviewEnvProvider>
        <div className="rv-side">
          {teach}
          <aside aria-label="Source">
            <SourcePanel
              draft={draft}
              fieldLabels={fieldLabels}
              selected={selected}
              statuses={statuses}
              summaryOf={summaryOf}
              fieldRules={fieldRules}
              showAll={showAll}
              onToggleAll={() => setShowAll((v) => !v)}
              onClose={() => setSelected(null)}
            />
          </aside>
        </div>
      </div>
      {below}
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

/** One thing Laimon read, with its quote, confidence, page and the link into the PDF. */
function SourceEntry({
  draft,
  label,
  status,
  name,
  field,
  fieldRules,
}: {
  draft: ReviewDraft;
  label: string;
  status: SourceStatus;
  name: string | null;
  field: ExtractedField | undefined;
  fieldRules: Record<string, { id: string; instruction: string }>;
}) {
  const page = field?.page ?? null;
  return (
    <div className="rv-panel__field">
      <p className="rv-panel__label">
        <strong>{label}</strong>{' '}
        <span className={`rv-chip rv-chip--${status}`}>
          <span aria-hidden="true" className="rv-chip__glyph">
            {chipGlyph[status]}
          </span>
          {chipText(status, field)}
        </span>
      </p>
      <p className="rv-read">
        Laimon read: <strong>{field?.value ?? 'nothing'}</strong>
      </p>
      {field?.evidence && (
        <blockquote className="rv-quote">
          <mark>{field.evidence}</mark>
        </blockquote>
      )}
      {name && fieldRules[name] && (
        <p className="draft__rule">Rule: {fieldRules[name]?.instruction}</p>
      )}
      {status !== 'missing' && (
        <p className="muted">Confidence {Math.round((field?.confidence ?? 0) * 100)}%</p>
      )}
      <p className="muted rv-panel__file" title={draft.filename}>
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
  );
}

/**
 * The sticky side panel: the source of the selected pill (one field, or every value of a card with
 * the printed clause), or every source when asked.
 */
function SourcePanel({
  draft,
  fieldLabels,
  selected,
  statuses,
  summaryOf,
  fieldRules,
  showAll,
  onToggleAll,
  onClose,
}: {
  draft: ReviewDraft;
  fieldLabels: Record<string, string>;
  selected: string | null;
  statuses: Record<string, SourceStatus>;
  summaryOf: (key: string) => CardSummary | undefined;
  fieldRules: Record<string, { id: string; instruction: string }>;
  showAll: boolean;
  onToggleAll: () => void;
  onClose: () => void;
}) {
  const card = isCard(selected) ? cardDef(selected) : undefined;
  // The draft fields behind a card, each once, in the card's order
  const cardNames = card
    ? [...new Set(card.names.map((n) => sourceOf(draft.fields, n)?.name ?? ''))].filter(Boolean)
    : [];
  const picked = selected && !card ? sourceOf(draft.fields, selected) : null;
  const summary = selected ? summaryOf(selected) : undefined;
  return (
    <div className="rv-panel">
      <div className="rv-panel__head">
        <h2>Source</h2>
        {selected && (
          <button
            type="button"
            className="rv-panel__close"
            aria-label="Close source"
            onClick={onClose}
          >
            ×
          </button>
        )}
      </div>
      {card ? (
        <div className="rv-panel__card">
          <p className="rv-panel__label">
            <strong>{card.label}</strong>{' '}
            <span className={`rv-chip rv-chip--${summary?.status ?? 'missing'}`}>
              {pillText(summary ?? { status: 'missing', confidence: null })}
            </span>
          </p>
          {cardNames.map((name) => (
            <SourceEntry
              key={name}
              draft={draft}
              label={fieldLabels[name] ?? name}
              status={sourceStatus(draft.fields[name])}
              name={name}
              field={draft.fields[name]}
              fieldRules={fieldRules}
            />
          ))}
          {cardNames.length === 0 && (
            <p className="muted">
              Laimon is not asked to read these values: type them in when the contract states them.
            </p>
          )}
          {(card.printed ?? []).map((name) =>
            draft.fields[name]?.value ? (
              <p key={name} className="rv-printed">
                <strong>{fieldLabels[name] ?? name} as printed:</strong> {draft.fields[name]?.value}
              </p>
            ) : null
          )}
        </div>
      ) : selected ? (
        <SourceEntry
          draft={draft}
          label={LABELS[selected] ?? selected}
          status={statuses[selected] ?? 'missing'}
          name={picked?.name ?? null}
          field={picked?.field}
          fieldRules={fieldRules}
        />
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
                {fieldRules[name] && (
                  <span className="draft__rule">Rule: {fieldRules[name].instruction}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
