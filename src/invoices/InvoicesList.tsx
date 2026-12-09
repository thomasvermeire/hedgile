import { useState } from 'react';
import { Link } from 'react-router';
import { DataTable, StatusChip, type ChipTone, type Column } from '../ui/DataTable';
import { FilterBar } from '../ui/FilterBar';
import { formatDate, formatNumber } from '../ui/format';
import { PageHeader } from '../ui/PageHeader';
import { invoiceKindLabels } from './invoices';
import {
  filterInvoices,
  invoiceFiltersActive,
  invoicesUrl,
  matchStatusLabels,
  NO_INVOICE_FILTERS,
  type InvoiceListFilters,
  type InvoiceListRow,
  type InvoiceMatchStatus,
} from './reconcile';

export const MATCH_TONES: Record<InvoiceMatchStatus, ChipTone> = {
  matched: 'success',
  deviations: 'danger',
  na: 'neutral',
};

/** Purchasing > Invoices: the purchase invoices and how each one fares in the three-way match. */
export function InvoicesList({ invoices }: { invoices: InvoiceListRow[] }) {
  const [filters, setFilters] = useState<InvoiceListFilters>(NO_INVOICE_FILTERS);
  const set = (patch: Partial<InvoiceListFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const shown = filterInvoices(invoices, filters);

  const columns: Column<InvoiceListRow>[] = [
    {
      key: 'invoice',
      header: 'Invoice',
      primary: true,
      render: (i) => i.externalNumber ?? i.number,
    },
    { key: 'type', header: 'Type', render: (i) => invoiceKindLabels[i.kind] },
    { key: 'vendor', header: 'Vendor', render: (i) => i.vendor },
    { key: 'contract', header: 'Contract', render: (i) => i.contractNumber },
    { key: 'delivery', header: 'Delivery', render: (i) => i.deliveryNumber ?? '—' },
    {
      key: 'date',
      header: 'Date',
      render: (i) => <span className="muted nowrap">{formatDate(i.invoiceDate)}</span>,
    },
    {
      key: 'total',
      header: 'Total',
      numeric: true,
      render: (i) => `${formatNumber(i.total)} ${i.currency}`,
    },
    {
      key: 'match',
      header: 'Match',
      render: (i) => <StatusChip tone={MATCH_TONES[i.matchStatus]}>{i.matchText}</StatusChip>,
    },
  ];

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: 'Process' }, { label: 'Purchasing' }, { label: 'Invoices' }]}
        title="Invoices"
      >
        {invoices.length} {invoices.length === 1 ? 'invoice' : 'invoices'}. Each one is checked
        against its contract, the delivery&apos;s lots and the quality (three-way match). New
        invoices come in through Laimon or Claude.
      </PageHeader>

      <FilterBar
        search={{
          label: 'Search invoices',
          placeholder: 'Search invoice, vendor, contract or delivery',
          value: filters.search,
          onChange: (search) => set({ search }),
        }}
        filters={[
          {
            label: 'Type',
            value: filters.kind,
            options: [
              { value: 'provisional', label: invoiceKindLabels.provisional },
              { value: 'final', label: invoiceKindLabels.final },
            ],
            onChange: (kind) => set({ kind: kind as InvoiceListFilters['kind'] }),
          },
          {
            label: 'Match',
            value: filters.status,
            options: (Object.keys(matchStatusLabels) as InvoiceMatchStatus[]).map((value) => ({
              value,
              label: matchStatusLabels[value],
            })),
            onChange: (status) => set({ status: status as InvoiceListFilters['status'] }),
          },
        ]}
        active={invoiceFiltersActive(filters)}
        onClear={() => setFilters(NO_INVOICE_FILTERS)}
      />

      <DataTable
        caption="Purchase invoices"
        columns={columns}
        rows={shown}
        rowKey={(i) => i.id}
        rowHref={(i) => invoicesUrl(i.id)}
        empty={
          invoices.length === 0 ? (
            <>
              No invoices yet. Read one at{' '}
              <Link to="/laimon/documents/new">Process &gt; Documents</Link>.
            </>
          ) : (
            'No invoices match the filters.'
          )
        }
        footer={`Showing ${shown.length} of ${invoices.length} ${invoices.length === 1 ? 'invoice' : 'invoices'}`}
      />
    </>
  );
}
