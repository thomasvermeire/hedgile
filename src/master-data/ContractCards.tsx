import { Link } from 'react-router';
import { StatusChip } from '../ui/DataTable';
import { formatDate } from '../ui/format';
import { CardStack, RelatedCard } from '../ui/RecordCards';
import type { RelatedContract } from './related-contracts';

/** The contract's own page, on its purchasing or sales side. */
export function contractPageUrl(c: Pick<RelatedContract, 'id' | 'direction'>): string {
  return `/process/${c.direction === 'purchase' ? 'purchasing' : 'sales'}/contracts/${encodeURIComponent(c.id)}`;
}

/**
 * The related records of a vendor, a customer or a material: one card per contract. The title is the
 * number and the type with the status as a chip; then the partner (for a material) or the material
 * (for a partner), the period, the quantity and what was delivered.
 */
export function ContractCards({
  contracts,
  show,
  empty,
}: {
  contracts: RelatedContract[];
  /** What the first value is: the contract's partner, or its materials. */
  show: 'partner' | 'material';
  empty: string;
}) {
  if (contracts.length === 0) return <p className="muted">{empty}</p>;
  return (
    <CardStack>
      {contracts.map((c) => (
        <RelatedCard
          key={c.id}
          label={`Contract ${c.number}`}
          title={
            <>
              <Link to={contractPageUrl(c)}>{c.number}</Link> ·{' '}
              {c.direction === 'purchase' ? 'Purchase' : 'Sales'}
            </>
          }
          aside={
            <StatusChip tone={c.status === 'open' ? 'info' : 'neutral'}>
              {c.status === 'open' ? 'Open' : 'Closed'}
            </StatusChip>
          }
          values={[
            show === 'partner'
              ? { label: c.direction === 'purchase' ? 'Vendor' : 'Customer', value: c.partnerName }
              : { label: 'Material', value: c.materials.join(', ') },
            { label: 'Period', value: `${formatDate(c.startDate)} – ${formatDate(c.endDate)}` },
            { label: 'Quantity', value: c.quantity },
            { label: 'Delivered', value: c.delivered },
          ]}
        />
      ))}
    </CardStack>
  );
}
