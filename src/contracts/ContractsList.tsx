import { isBackdated } from '../posting/dates';
import { StatusChip, type Column } from '../ui/DataTable';
import { formatDate } from '../ui/format';
import { ListPage } from '../ui/ListPage';
import { rowClassName } from '../ui/rows';
import { directionLabels, partnerRoleOf, type ContractListRow, type Direction } from './contracts';
import { CONTRACT_STATUS_LABELS, contractRules } from './list-view';

export const contractsBase = (direction: Direction) =>
  `/process/${directionLabels[direction].menu}/contracts`;

/** Purchasing > Contracts and Sales > Contracts: the list. The form is its own page (`contracts/new`). */
export function ContractsList({
  direction,
  contracts,
}: {
  direction: Direction;
  contracts: ContractListRow[];
}) {
  const labels = directionLabels[direction];
  const base = contractsBase(direction);
  const partnerLabel = partnerRoleOf[direction] === 'vendor' ? 'Vendor' : 'Customer';
  const columns: Column<ContractListRow>[] = [
    { key: 'number', header: 'Contract', primary: true, render: (c) => c.number },
    { key: 'partner', header: partnerLabel, render: (c) => c.partnerName },
    {
      key: 'material',
      header: 'Material',
      render: (c) => c.materials.map((m) => `${m.code} · ${m.name}`).join(', ') || '—',
    },
    {
      key: 'period',
      header: 'Period',
      render: (c) => (
        <span className="nowrap">
          {formatDate(c.startDate)} to {formatDate(c.endDate)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (c) => (
        <StatusChip tone={c.status === 'open' ? 'success' : 'neutral'}>
          {CONTRACT_STATUS_LABELS[c.status]}
        </StatusChip>
      ),
    },
    {
      key: 'posted',
      header: 'Posted ↓',
      render: (c) => <span className="nowrap">{formatDate(c.postingDate)}</span>,
    },
  ];
  return (
    <ListPage
      list={`contracts-${direction}`}
      breadcrumb={[
        { label: 'Process' },
        { label: direction === 'purchase' ? 'Purchasing' : 'Sales' },
        { label: 'Contracts' },
      ]}
      title="Contracts"
      noun={{ singular: 'contract', plural: 'contracts' }}
      summary={(rows) => `${rows.length} ${rows.length === 1 ? 'contract' : 'contracts'}`}
      newTo={`${base}/new`}
      newLabel={`New ${labels.singular.toLowerCase()}`}
      rows={contracts}
      rules={contractRules}
      selects={[
        {
          key: 'partner',
          label: partnerLabel,
          allLabel: `All ${partnerLabel === 'Vendor' ? 'vendors' : 'customers'}`,
          pick: (c) => ({ value: c.partnerId, label: c.partnerName }),
        },
        {
          key: 'material',
          label: 'Material',
          allLabel: 'All materials',
          pick: (c) => c.materials.map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` })),
        },
        {
          key: 'status',
          label: 'Status',
          allLabel: 'All statuses',
          pick: (c) => ({ value: c.status, label: CONTRACT_STATUS_LABELS[c.status] }),
        },
      ]}
      search={{
        label: 'Search contracts',
        placeholder: `Number, ${partnerLabel.toLowerCase()} or material`,
      }}
      dateLabel="Posted"
      caption={labels.plural}
      columns={columns}
      rowKey={(c) => c.id}
      rowHref={(c) => `${base}/${c.id}`}
      rowClassName={(c) => rowClassName({ backtrading: isBackdated(c.postingDate, c.systemDate) })}
      emptyHint="A contract holds the vendor or customer, the item, its quality and how the metals are priced."
    />
  );
}
