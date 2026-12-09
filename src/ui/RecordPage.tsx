import { useState, type ReactNode } from 'react';
import { Link, useNavigation } from 'react-router';
import { Lock } from './Lock';
import { PageHeader, type BreadcrumbItem } from './PageHeader';

export interface RecordTab {
  id: string;
  label: string;
  /** A tab that opens only later (e.g. the overview tabs of a contract that is not saved yet). */
  locked?: boolean;
  /** A field on this tab has a validation error: the tab shows a marker. */
  hasError?: boolean;
}

export interface SummaryItem {
  label: string;
  value: ReactNode;
}

/** The tab a record page opens on: the asked one when it exists and is open, else the first open tab. */
export function initialTab(tabs: RecordTab[], asked?: string | null): string {
  const open = tabs.filter((t) => !t.locked);
  return open.find((t) => t.id === asked)?.id ?? open[0]?.id ?? '';
}

/** The message of a field, or of the first row of a list field (`typicalAnalysis.0.percentage`). */
export function fieldError(
  errors: Partial<Record<string, string>>,
  field: string
): string | undefined {
  return errors[field] ?? Object.entries(errors).find(([key]) => key.startsWith(`${field}.`))?.[1];
}

/**
 * The tabs that hold a field with an error: `fieldsByTab` lists the form fields of each tab and
 * `errors` is what the server answered per field (a row of a list is `field.0.part`, it belongs to
 * `field`). A field no tab claims marks the first tab, so an
 * error is never hidden.
 */
export function tabsWithErrors(
  errors: Partial<Record<string, string>>,
  fieldsByTab: Record<string, readonly string[]>
): Set<string> {
  const tabs = Object.keys(fieldsByTab);
  const marked = new Set<string>();
  for (const [field, message] of Object.entries(errors)) {
    if (!message) continue;
    const owner =
      tabs.find((tab) => fieldsByTab[tab]?.some((f) => field === f || field.startsWith(`${f}.`))) ??
      tabs[0];
    if (owner) marked.add(owner);
  }
  return marked;
}

/**
 * One record (a contract, a material, a vendor ...) on a full-width page: header with breadcrumb,
 * title, status chip and the actions (Back to list, Cancel, Save), an optional summary strip and
 * tabs. Every panel stays mounted (inactive ones are `hidden`), so one form spread over several tabs
 * still submits all its fields; `panel(id)` renders the content of a tab. A tab with `hasError` shows
 * a red marker, a `locked` tab a lock and cannot be opened.
 *
 * The form: wrap the page in `<Form id={formId}>` when no tab holds a form of its own; otherwise put
 * the form around the edit tabs' fields only, or give those fields `form={formId}` (HTML forms do
 * not nest).
 */
export function RecordPage({
  breadcrumb,
  title,
  status,
  listUrl,
  formId,
  saveLabel,
  summary,
  tabs,
  activeTab,
  onTabChange,
  lockedNote,
  tabBar,
  backToList = false,
  hasErrors = false,
  panel,
}: {
  breadcrumb: BreadcrumbItem[];
  title: string;
  status?: ReactNode;
  listUrl: string;
  /** The form the Save button submits; without it there is no Cancel / Save (read-only record). */
  formId?: string;
  saveLabel?: string;
  summary?: SummaryItem[];
  tabs: RecordTab[];
  /** Controlled tab; without it the page keeps the open tab itself. */
  activeTab?: string;
  onTabChange?: (id: string) => void;
  /** Shown under the tabs while some tabs are locked. */
  lockedNote?: string;
  /**
   * A tab bar of the page's own (the contract page groups its tabs); it replaces the plain tab list
   * and the locked note. `tabs` still lists every tab that has a panel.
   */
  tabBar?: ReactNode;
  /** A "Back to list" link next to Cancel. */
  backToList?: boolean;
  hasErrors?: boolean;
  panel: (id: string) => ReactNode;
}) {
  const busy = useNavigation().state === 'submitting';
  const [own, setOwn] = useState(() => initialTab(tabs));
  const current = activeTab ?? own;
  const select = (id: string) => {
    if (activeTab === undefined) setOwn(id);
    onTabChange?.(id);
  };
  const anyLocked = tabs.some((t) => t.locked);

  return (
    <div className="record-page">
      <PageHeader
        breadcrumb={breadcrumb}
        title={title}
        badge={status}
        action={
          <>
            {backToList && formId && (
              <Link to={listUrl} className="button">
                Back to list
              </Link>
            )}
            <Link to={listUrl} className="button">
              {formId ? 'Cancel' : 'Back to list'}
            </Link>
            {formId && (
              <button
                type="submit"
                form={formId}
                className="button button--primary"
                disabled={busy}
              >
                {busy ? 'Saving…' : (saveLabel ?? 'Save changes')}
              </button>
            )}
          </>
        }
      />
      {hasErrors && (
        <p className="field__error" role="alert">
          Not saved. Check the tabs marked with a dot.
        </p>
      )}
      {summary && summary.length > 0 && (
        <section aria-label="Summary" className="record-page__summary">
          {summary.map((item) => (
            <div key={item.label}>
              <div className="record-page__summary-label">{item.label}</div>
              <div className="record-page__summary-value">{item.value}</div>
            </div>
          ))}
        </section>
      )}
      {tabBar ?? (
        <>
          <div role="tablist" aria-label={`${title} sections`} className="tabs record-page__tabs">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-controls={`panel-${tab.id}`}
                aria-selected={tab.id === current}
                disabled={tab.locked}
                onClick={() => select(tab.id)}
              >
                {tab.label}
                {tab.locked && <Lock label={`${tab.label} opens once the record is saved`} />}
                {tab.hasError && (
                  <span className="record-page__error-dot" role="img" aria-label="has errors" />
                )}
              </button>
            ))}
          </div>
          {anyLocked && lockedNote && <p className="muted record-page__note">{lockedNote}</p>}
        </>
      )}
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`panel-${tab.id}`}
          {...(tabBar ? { 'aria-label': tab.label } : { 'aria-labelledby': `tab-${tab.id}` })}
          hidden={tab.id !== current}
        >
          {tab.locked ? null : panel(tab.id)}
        </div>
      ))}
    </div>
  );
}
