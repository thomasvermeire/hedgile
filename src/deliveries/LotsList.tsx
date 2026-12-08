import { useState } from 'react';
import { Link } from 'react-router';
import type { Direction } from '../contracts/contracts';
import type { StorageLocationOption } from '../master-data/plants';
import { isBackdated } from '../posting/dates';
import { DataTable, StatusChip, type ChipTone, type Column } from '../ui/DataTable';
import { StatCards } from '../ui/ContextPanel';
import { FilterBar } from '../ui/FilterBar';
import { DateField } from '../ui/FormTemplate';
import { formatDate, formatNumber } from '../ui/format';
import { PageHeader } from '../ui/PageHeader';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { rowClassName } from '../ui/rows';
import type { AssayStatus, Delivery, Lot } from './deliveries';
import {
  ASSAY_LABELS,
  filterLots,
  filtersActive,
  metalColumns,
  NO_FILTERS,
  summarise,
  type LotFilters,
} from './lots-view';
import { lotsUrl, sideTitle } from './urls';

const ASSAY_TONES: Record<AssayStatus, ChipTone> = {
  final: 'success',
  provisional: 'warning',
  awaiting: 'neutral',
};

/** Purchasing > Lots and Sales > Lots: the list view. The form is its own page (`lots/new`, `lots/:id`). */
export function LotsList({
  direction,
  lots,
  deliveries,
  locations,
}: {
  direction: Direction;
  lots: Lot[];
  deliveries: Delivery[];
  locations: StorageLocationOption[];
}) {
  const [filters, setFilters] = useState<LotFilters>(NO_FILTERS);
  // Bumped when the filters are cleared, so the date fields start empty again.
  const [cleared, setCleared] = useState(0);
  const set = (patch: Partial<LotFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const storageLabel = (id: string | null) =>
    (id && locations.find((l) => l.id === id)?.label) || '—';

  const shown = filterLots(lots, filters, storageLabel);
  const summary = summarise(shown);
  const metals = metalColumns(lots);
  const side = sideTitle(direction);

  const columns: Column<Lot>[] = [
    { key: 'lot', header: 'Lot', primary: true, render: (l) => l.number },
    { key: 'delivery', header: 'Delivery', render: (l) => l.deliveryNumber },
    {
      key: 'storage',
      header: 'Storage',
      render: (l) => <span className="muted">{storageLabel(l.storageLocationId)}</span>,
    },
    {
      key: 'nww',
      header: 'NWW',
      unit: 'kg',
      numeric: true,
      render: (l) => (
        <ProvenanceValue objectType="lot" objectId={l.id} field="nwwKg">
          {formatNumber(l.nwwKg)}
        </ProvenanceValue>
      ),
    },
    { key: 'h2o', header: 'H2O', unit: '%', numeric: true, render: (l) => formatNumber(l.h2oPct) },
    {
      key: 'ndw',
      header: 'NDW',
      unit: 'kg',
      numeric: true,
      render: (l) => (
        <>
          {l.ndwOverridden && <span className="visually-hidden">Overridden. </span>}
          <ProvenanceValue objectType="lot" objectId={l.id} field="ndwKg">
            <strong>{formatNumber(l.ndwKg)}</strong>
          </ProvenanceValue>
          {l.ndwOverridden && (
            <span className="data-table__flag" title="NDW was entered by hand" aria-hidden="true">
              {' '}
              *
            </span>
          )}
        </>
      ),
    },
    ...metals.map((symbol): Column<Lot> => ({
      key: `metal-${symbol}`,
      header: symbol,
      unit: '%',
      numeric: true,
      render: (l) => formatNumber(l.elements.find((e) => e.element === symbol)?.percentage),
    })),
    {
      key: 'delivered',
      header: 'Delivered',
      render: (l) => <span className="muted nowrap">{formatDate(l.deliveryDate)}</span>,
    },
    {
      key: 'assay',
      header: 'Assay status',
      render: (l) => (
        <StatusChip tone={ASSAY_TONES[l.assayStatus]}>{ASSAY_LABELS[l.assayStatus]}</StatusChip>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        breadcrumb={[{ label: 'Process' }, { label: side }, { label: 'Lots' }]}
        title="Lots"
        action={
          <Link to={lotsUrl(direction, 'new')} className="button button--primary">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M8 3v10M3 8h10" />
            </svg>
            New lot
          </Link>
        }
      >
        {summary.count} {summary.count === 1 ? 'lot' : 'lots'} · {formatNumber(summary.nwwKg)} kg
        NWW · {formatNumber(summary.ndwKg)} kg NDW
      </PageHeader>

      {lots.length > 0 && (
        <StatCards
          items={[
            { label: 'NWW', value: formatNumber(summary.nwwKg), unit: 'kg' },
            { label: 'Weighted H2O', value: summary.h2oPct, unit: '%' },
            { label: 'NDW', value: formatNumber(summary.ndwKg), unit: 'kg' },
            ...(summary.metal
              ? [
                  {
                    label: `Contained ${summary.metal.symbol} · ${summary.metal.assayed} of ${summary.count} with content`,
                    value: formatNumber(summary.metal.kg),
                    unit: 'kg',
                  },
                ]
              : []),
          ]}
        />
      )}

      <FilterBar
        search={{
          label: 'Search lots',
          placeholder: 'Search lot, delivery or contract',
          value: filters.search,
          onChange: (search) => set({ search }),
        }}
        filters={[
          {
            label: 'Delivery',
            value: filters.deliveryId,
            options: deliveries.map((d) => ({ value: d.id, label: d.number })),
            onChange: (deliveryId) => set({ deliveryId }),
          },
          {
            label: 'Storage',
            value: filters.storageLocationId,
            options: locations.map((l) => ({ value: l.id, label: l.label })),
            onChange: (storageLocationId) => set({ storageLocationId }),
          },
          {
            label: 'Assay',
            value: filters.assay,
            options: (Object.keys(ASSAY_LABELS) as AssayStatus[]).map((value) => ({
              value,
              label: ASSAY_LABELS[value],
            })),
            onChange: (assay) => set({ assay: assay as LotFilters['assay'] }),
          },
        ]}
        active={filtersActive(filters)}
        onClear={() => {
          setFilters(NO_FILTERS);
          setCleared((n) => n + 1);
        }}
      >
        <DateField
          key={`from-${cleared}`}
          label="Delivered from"
          name="from"
          defaultValue=""
          onValueChange={(from) => set({ from })}
        />
        <DateField
          key={`to-${cleared}`}
          label="Delivered to"
          name="to"
          defaultValue=""
          onValueChange={(to) => set({ to })}
        />
      </FilterBar>

      <DataTable
        caption={`${side} lots`}
        columns={columns}
        rows={shown}
        rowKey={(l) => l.id}
        rowHref={(l) => lotsUrl(direction, l.id)}
        rowClassName={(l) =>
          rowClassName({ backtrading: isBackdated(l.postingDate, l.systemDate) })
        }
        empty={
          lots.length === 0 ? (
            <>
              No lots yet. <Link to={lotsUrl(direction, 'new')}>Create the first lot</Link>.
            </>
          ) : (
            'No lots match the filters.'
          )
        }
        footer={`Showing ${shown.length} of ${lots.length} ${lots.length === 1 ? 'lot' : 'lots'}`}
      />
    </>
  );
}
