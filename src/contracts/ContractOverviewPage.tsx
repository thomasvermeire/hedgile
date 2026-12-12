import { useEffect, useState, type ReactNode } from 'react';
import { Form, useSearchParams } from 'react-router';
import { useContractChecks } from '../checks/useContractChecks';
import { useTestMode } from '../deliveries/ProcessPages';
import { contractSummary } from '../laimon/contract-summary';
import {
  ContractLayout,
  firstErrorTab as firstSharedErrorTab,
  reviewTabs,
  useLiveValues,
} from '../laimon/ContractLayout';
import type { OpenContractTab } from '../hedging/LineTables';
import type { ReviewEnv } from '../laimon/ReviewLine';
import { StatusChip } from '../ui/DataTable';
import { formatNumber } from '../ui/format';
import { useUnsavedGuard } from '../ui/useUnsavedGuard';
import { localToday } from '../posting/dates';
import { directionLabels } from './contracts';
import type { ContractPickers } from './ContractForm';
import { overviewTabs, type ContractOverview, type OverviewTabId } from './overview';
import {
  ChangesCard,
  ContractRecordCard,
  DeliveriesTab,
  DocumentsTab,
  HedgingTab,
  InvoicesTab,
  PricingTab,
  QualityTab,
  WaterfallCard,
} from './OverviewTabs';
import {
  newParts,
  newStarts,
  pickerOptions,
  savedOptions,
  savedParts,
  savedPricingLines,
  savedStarts,
} from './saved-form';

const FORM_ID = 'contract-form';

type Errors = Partial<Record<string, string>>;

const NO_ERRORS: Errors = {};

function breadcrumbOf(direction: 'purchase' | 'sales', last: string) {
  const labels = directionLabels[direction];
  return [
    { label: 'Process' },
    { label: direction === 'purchase' ? 'Purchasing' : 'Sales' },
    { label: 'Contracts', to: `/process/${labels.menu}/contracts` },
    { label: last },
  ];
}

/**
 * `contracts/new`: the same layout as a saved contract (`ContractLayout`): header, summary card and the
 * Header, Item and quality and Pricing conditions tabs, every empty line open to type in. The saved-only
 * tabs wait until it is created. It posts the contract form's fields (`contractBody`).
 */
export function NewContractPage({
  direction,
  pickers,
  errors = NO_ERRORS,
}: {
  direction: 'purchase' | 'sales';
  pickers: ContractPickers;
  errors?: Errors | undefined;
}) {
  const [tab, setTab] = useSavedTab(errors);
  const testMode = useTestMode();
  const role = direction === 'purchase' ? 'Vendor' : 'Customer';
  const [starts] = useState(() => newStarts(localToday()));
  const [parts] = useState(newParts);
  const live = useLiveValues(starts);
  const guard = useContractGuard(errors, null);
  const env: ReviewEnv = {
    errors,
    error: (...keys) => keys.map((key) => errors[key]).find(Boolean),
    onCommit: (_names, values) => {
      live.record(values);
      guard.touch();
    },
  };
  const now = live.values;
  const title = direction === 'purchase' ? 'New purchase contract' : 'New sales contract';
  const summary = contractSummary({
    role,
    partnerName: pickers.partners.find((p) => p.id === now.partnerId)?.name ?? null,
    startDate: now.startDate ?? '',
    endDate: now.endDate ?? '',
    materialName: pickers.materials.find((m) => m.id === now.materialId)?.name ?? null,
    quantity: now.quantity ?? '',
    unit: now.unit ?? '',
    currency: now.currency || 'USD',
    provisionalPct: now.provisionalPct ?? '',
    value: 'After save',
  });
  return (
    <Form method="post" id={FORM_ID} className="contract-record" noValidate {...guard.formProps}>
      <ContractLayout
        env={env}
        options={pickerOptions(pickers)}
        starts={starts}
        testMode={testMode}
        role={role}
        pricingLines={NO_LINES}
        saved={parts}
        breadcrumb={breadcrumbOf(direction, title)}
        title={title}
        status={<StatusChip>Draft</StatusChip>}
        listUrl={`/process/${directionLabels[direction].menu}/contracts`}
        formId={FORM_ID}
        backToList
        saveLabel="Create contract"
        summary={summary}
        errors={errors}
        tab={tab}
        onTabChange={setTab}
      />
      {guard.dialog}
    </Form>
  );
}

const NO_LINES: never[] = [];

/** A tab id the contract page knows (`?tab=` of a link from another tab or another window). */
function knownTab(id: string | null): string | null {
  if (!id) return null;
  return [...reviewTabs, ...overviewTabs].some((t) => t.id === id) ? id : null;
}

const UNSAVED =
  'You changed this contract and nothing is saved yet. If you leave, the changes are lost.';

/**
 * The unsaved-changes guard of a contract page: a typed change or a line's Save marks the page dirty;
 * leaving it then asks first (and closing the tab gets the browser's warning). Submitting the form is
 * not stopped; a failed save (new `errors`) guards again, and a saved contract that comes back from
 * the loader (new `saved`) starts clean.
 */
function useContractGuard(errors: Errors, saved: unknown) {
  const [dirty, setDirty] = useState(false);
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setDirty(false);
  }
  const { markLeaving, stayAgain, dialog } = useUnsavedGuard(dirty, UNSAVED);
  useEffect(() => {
    stayAgain();
  }, [errors, saved, stayAgain]);
  return {
    dialog,
    touch: () => setDirty(true),
    formProps: { onChange: () => setDirty(true), onSubmit: markLeaving },
  };
}

/**
 * The open tab of a contract; it starts on `initial` (the `?tab=` of the address) and after a failed save
 * it moves to the first tab that has an error.
 */
function useSavedTab(errors: Errors, initial: string | null = null) {
  const [tab, setTab] = useState<string>(() => firstSharedErrorTab(errors) ?? initial ?? 'details');
  const [seen, setSeen] = useState(errors);
  if (seen !== errors) {
    setSeen(errors);
    const first = firstSharedErrorTab(errors);
    if (first) setTab(first);
  }
  return [tab, setTab] as const;
}

/**
 * One page per contract, laid out like a draft contract in review mode (`ContractLayout`): header,
 * summary card and the Header, Item and quality and Pricing conditions tabs as cards of read-only lines
 * with a pencil, then the saved-only tabs (Deliveries and lots ...); the Header tab ends with the
 * "Dates and provenance" card in the same card style.
 * It posts the same form fields the contract form always did (`contractBody`).
 */
export function ContractOverviewPage({
  overview,
  pickers,
  errors = NO_ERRORS,
  contractValue = null,
}: {
  overview: ContractOverview;
  pickers: ContractPickers;
  errors?: Errors | undefined;
  contractValue?: { total: string; currency: string } | null | undefined;
}) {
  const [params] = useSearchParams();
  const [tab, setTab] = useSavedTab(errors, knownTab(params.get('tab')));
  /** The Pricing lines and Hedging lines tabs link to each other: open the tab, then show the section. */
  const openTab: OpenContractTab = (id, anchor) => {
    setTab(id);
    window.setTimeout(
      () => document.getElementById(anchor)?.scrollIntoView?.({ block: 'start' }),
      0
    );
  };
  const testMode = useTestMode();
  const c = overview.contract;
  const multiItem = c.items.length > 1;
  const role = c.direction === 'purchase' ? 'Vendor' : 'Customer';
  const starts = savedStarts(c);
  const live = useLiveValues(starts);
  const options = savedOptions(pickers, c);
  const checks = useContractChecks(
    c.id,
    tab === 'quality' || tab === 'deliveries' || tab === 'invoices'
  );
  const guard = useContractGuard(errors, overview);
  const env: ReviewEnv = {
    errors,
    error: (...keys) => keys.map((key) => errors[key]).find(Boolean),
    onCommit: (_names, values) => {
      live.record(values);
      guard.touch();
    },
  };
  const now = live.values;
  const summary = contractSummary({
    role,
    partnerName: pickers.partners.find((p) => p.id === now.partnerId)?.name ?? null,
    startDate: now.startDate ?? '',
    endDate: now.endDate ?? '',
    materialName: pickers.materials.find((m) => m.id === now.materialId)?.name ?? null,
    quantity: now.quantity ?? '',
    unit: now.unit ?? '',
    currency: now.currency || 'USD',
    provisionalPct: now.provisionalPct ?? '',
    value: contractValue
      ? `${formatNumber(contractValue.total)} ${contractValue.currency}`
      : 'Not valued yet',
  });
  const panels: Record<OverviewTabId, ReactNode> = {
    deliveries: <DeliveriesTab o={overview} checks={checks} />,
    quality: <QualityTab o={overview} checks={checks} />,
    invoices: <InvoicesTab o={overview} checks={checks} />,
    pricing: <PricingTab o={overview} onOpenTab={openTab} />,
    hedging: (
      <>
        <HedgingTab o={overview} onOpenTab={openTab} />
        <ChangesCard o={overview} />
      </>
    ),
    waterfall: <WaterfallCard contractId={c.id} enabled={tab === 'waterfall'} />,
    documents: <DocumentsTab o={overview} />,
  };
  return (
    <Form method="post" id={FORM_ID} className="contract-record" noValidate {...guard.formProps}>
      <ContractLayout
        env={env}
        options={options}
        starts={starts}
        testMode={testMode}
        role={role}
        pricingLines={savedPricingLines(c)}
        saved={savedParts(c)}
        multiItem={multiItem}
        breadcrumb={breadcrumbOf(c.direction, c.number)}
        title={c.number}
        status={
          <StatusChip tone={c.status === 'open' ? 'success' : 'neutral'}>
            {c.status === 'open' ? 'Open' : 'Closed'}
          </StatusChip>
        }
        listUrl={`/process/${directionLabels[c.direction].menu}/contracts`}
        {...(multiItem ? {} : { formId: FORM_ID })}
        backToList
        saveLabel="Save changes"
        summary={summary}
        errors={errors}
        tab={tab}
        onTabChange={setTab}
        headerExtra={<ContractRecordCard o={overview} />}
        extraTabs={overviewTabs}
        extraPanel={(id) => panels[id as OverviewTabId]}
      />
      {guard.dialog}
    </Form>
  );
}
