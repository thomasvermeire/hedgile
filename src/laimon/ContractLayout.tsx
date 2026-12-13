import { useCallback, useState, type ReactNode } from 'react';
import { ContractTabBar } from '../contracts/ContractTabBar';
import { RecordPage, type RecordTab, type SummaryItem } from '../ui/RecordPage';
import type { BreadcrumbItem } from '../ui/PageHeader';
import type { ConfirmOptions } from './ConfirmDocumentFields';
import type { AnalysisDraftLine, ChargeDraftLine } from './contract-draft';
import { NonMetalSection } from './ReviewCostsTab';
import { HeaderTab } from './ReviewHeaderTab';
import { ItemTab, type SavedItem } from './ReviewItemTab';
import { ReviewEnvProvider, type ReviewEnv } from './ReviewLine';
import { MetalPricingSection, type PricingLine } from './ReviewPricingTab';

type Errors = Partial<Record<string, string>>;

/**
 * The tabs a contract page shares between a draft in review mode and a saved contract, in order.
 * Charges and costs belong to Pricing conditions and the container limits to Item and quality.
 */
export const reviewTabs = [
  { id: 'details', label: 'Header' },
  { id: 'item', label: 'Item and quality' },
  { id: 'pricing-conditions', label: 'Pricing conditions' },
] as const;

const sharedIds: readonly string[] = reviewTabs.map((t) => t.id);

/** The tab that holds the field a server error is about. */
export function tabOfError(key: string): string {
  if (key.startsWith('containerLimits')) return 'item';
  if (
    key.startsWith('charges') ||
    key.startsWith('otherConditions') ||
    key.startsWith('penalties') ||
    ['fixedCosts', 'freightReimbursement', 'freightReimbursementCap'].includes(key)
  )
    return 'pricing-conditions';
  if (key === 'pricing' || key.startsWith('items.0.pricing')) return 'pricing-conditions';
  if (key.startsWith('analysis') || key.startsWith('items.0.quality')) return 'item';
  if (key === 'items' || key.startsWith('items.')) return 'item';
  if (
    [
      'materialId',
      'quantity',
      'unit',
      'tolerancePct',
      'qualitySpec',
      'originCountry',
      'originText',
    ].includes(key)
  )
    return 'item';
  return 'details';
}

export function firstErrorTab(errors: Errors): string | null {
  const tabs = Object.entries(errors)
    .filter(([, message]) => Boolean(message))
    .map(([key]) => tabOfError(key));
  return reviewTabs.find((t) => tabs.includes(t.id))?.id ?? null;
}

/**
 * The values of the form as the person has left them: what each form field started with, laid over by
 * every line that was saved with other values. The summary card reads them.
 */
export function useLiveValues(starts: Record<string, string>) {
  const [live, setLive] = useState<Record<string, string>>({});
  const record = useCallback((values?: Record<string, string>) => {
    if (values) setLive((prev) => ({ ...prev, ...values }));
  }, []);
  return { values: { ...starts, ...live }, record };
}

/** The pills of a draft's cards; a saved contract passes none. */
export interface LayoutPills {
  parties?: ReactNode;
  dates?: ReactNode;
  terms?: ReactNode;
  item?: ReactNode;
  quality?: ReactNode;
  charges?: ReactNode;
  costs?: ReactNode;
  penalties?: ReactNode;
  /** The one pill of a metal's pricing card. */
  pricing?: (metal: string) => ReactNode;
}

/** What only a saved contract has: its own charges, quality lines and container limits. */
export interface SavedParts {
  /** Null on a contract that is not created yet (`contracts/new`). */
  contractId: string | null;
  item: SavedItem;
  charges: readonly Record<string, string>[];
  /** Other pricing conditions (lump sums): description, direction, amount, currency and lineNo. */
  otherConditions?: readonly Record<string, string>[];
  /** The impurity penalty rows: elements, unit, freeLimit, step, ratePerStep, currency ... and lineNo. */
  penalties?: readonly Record<string, string>[];
}

export interface ContractLayoutProps {
  env: ReviewEnv;
  options: ConfirmOptions;
  /** What each form field starts with. */
  starts: Record<string, string>;
  flagged?: (names: readonly string[]) => boolean;
  vendorName?: string;
  testMode: boolean;
  role?: 'Vendor' | 'Customer';
  pricingLines: readonly PricingLine[];
  /** Draft only: the lines Laimon read. */
  analysis?: readonly AnalysisDraftLine[];
  analysisFlagged?: boolean;
  charges?: readonly ChargeDraftLine[];
  /** Draft only: the penalty rows Laimon read (`penalty.N.*` names). */
  penalties?: readonly Record<string, string>[];
  notices?: ReactNode;
  pills?: LayoutPills;
  saved?: SavedParts;
  /** A contract with several items stays read-only: the shared tabs show a note instead. */
  multiItem?: boolean;
  // The page around the tabs
  breadcrumb: BreadcrumbItem[];
  title: string;
  status: ReactNode;
  listUrl: string;
  formId?: string;
  saveLabel?: string;
  backToList?: boolean;
  summary: SummaryItem[];
  errors: Errors;
  tab: string;
  onTabChange: (id: string) => void;
  /** Tabs only a saved contract has (Deliveries and lots ...), after the shared ones. */
  extraTabs?: readonly { id: string; label: string }[];
  extraPanel?: (id: string) => ReactNode;
  /** Saved contract only: shown at the end of the Header tab (the "Dates and provenance" card). */
  headerExtra?: ReactNode;
}

const NO_FLAGS = () => false;

/**
 * One layout for a contract: header, summary card, the tab bar and the shared tabs (Header, Item and
 * quality, Pricing conditions) as cards of read-only lines with a pencil. A draft in review mode and a
 * saved contract both render it; the draft hands in its source pills and the lines Laimon read, the
 * saved page its own rows and its saved-only tabs. Wrap it in the `<Form>` that posts the values.
 */
export function ContractLayout(props: ContractLayoutProps) {
  const { env, options, starts, saved, errors, extraTabs = [], tab, multiItem = false } = props;
  // The contract form of a contract that is not created yet: contract names, no saved-only tabs.
  const isNew = Boolean(saved) && !saved?.contractId;
  const flagged = props.flagged ?? NO_FLAGS;
  const pills = props.pills ?? {};
  const tabs: RecordTab[] = reviewTabs.map((t) => ({
    id: t.id,
    label: t.label,
    hasError: Object.entries(errors).some(([key, message]) => message && tabOfError(key) === t.id),
  }));

  function sharedPanel(id: string): ReactNode {
    if (multiItem) {
      return (
        <>
          <p className="muted">
            This contract has several items; it cannot be edited here until item editing is
            available.
          </p>
          {id === 'details' && props.headerExtra}
        </>
      );
    }
    switch (id) {
      case 'details':
        return (
          <>
            {saved?.contractId && <input type="hidden" name="id" value={saved.contractId} />}
            <HeaderTab
              env={env}
              options={options}
              starts={starts}
              flagged={flagged}
              vendorName={props.vendorName ?? ''}
              testMode={props.testMode}
              notices={props.notices}
              role={props.role ?? 'Vendor'}
              saved={Boolean(saved)}
              isNew={isNew}
              pills={{ parties: pills.parties, dates: pills.dates, terms: pills.terms }}
            />
            {props.headerExtra}
          </>
        );
      case 'item':
        return (
          <ItemTab
            env={env}
            options={options}
            starts={starts}
            flagged={flagged}
            analysis={props.analysis ?? []}
            analysisFlagged={props.analysisFlagged ?? false}
            pills={{ item: pills.item, quality: pills.quality }}
            {...(saved ? { saved: saved.item } : {})}
          />
        );
      default:
        return (
          <>
            <MetalPricingSection
              env={env}
              options={options}
              lines={props.pricingLines}
              pillFor={(metal) => pills.pricing?.(metal) ?? null}
            />
            <NonMetalSection
              env={env}
              charges={props.charges ?? []}
              currency={starts.currency ?? ''}
              starts={starts}
              chargesPill={pills.charges}
              costsPill={pills.costs}
              penalties={saved ? (saved.penalties ?? []) : (props.penalties ?? [])}
              penaltiesPill={pills.penalties}
              {...(saved
                ? {
                    saved: {
                      charges: saved.charges,
                      otherConditions: saved.otherConditions ?? [],
                      contractId: saved.contractId,
                    },
                  }
                : {})}
            />
          </>
        );
    }
  }

  const allTabs: RecordTab[] = [...tabs, ...extraTabs.map((t) => ({ id: t.id, label: t.label }))];
  return (
    <ReviewEnvProvider value={env}>
      <RecordPage
        breadcrumb={props.breadcrumb}
        title={props.title}
        status={props.status}
        listUrl={props.listUrl}
        {...(props.formId ? { formId: props.formId } : {})}
        {...(props.saveLabel ? { saveLabel: props.saveLabel } : {})}
        backToList={props.backToList ?? false}
        summary={props.summary}
        tabs={allTabs}
        activeTab={tab}
        onTabChange={props.onTabChange}
        tabBar={
          <ContractTabBar
            formTabs={tabs}
            current={tab}
            onSelect={props.onTabChange}
            saved={Boolean(saved) && !isNew}
          />
        }
        hasErrors={tabs.some((t) => t.hasError)}
        panel={(id) =>
          sharedIds.includes(id) ? sharedPanel(id) : (props.extraPanel?.(id) ?? null)
        }
      />
    </ReviewEnvProvider>
  );
}
