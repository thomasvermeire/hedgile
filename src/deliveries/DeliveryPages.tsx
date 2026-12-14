import { useLocation, useParams } from 'react-router';
import type { Direction } from '../contracts/contracts';
import { isBackdated, today } from '../posting/dates';
import { StatusChip, type Column } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { formatDate, formatNumber } from '../ui/format';
import { FormPage } from '../ui/FormPage';
import { ListPage } from '../ui/ListPage';
import { PostingDateField } from '../ui/PostingDateField';
import { rowClassName } from '../ui/rows';
import type { QualityStage } from '../quality/stages';
import type { CallOff, Delivery, Totals } from './deliveries';
import { DECLARED_SOURCE_LABELS, type OutturnRow } from './declared';
import { DeclaredFields, OutturnSection } from './DeclaredSection';
import { ShipmentReferencesFields } from './ReferencesSection';
import { DELIVERY_STATUS_LABELS, deliveryRules, totalNwwMt, type DeliveryRow } from './list-view';
import { Select, useErrors, useTestMode } from './ProcessPages';
import { sideTitle } from './urls';

const NOUN = { singular: 'delivery', plural: 'deliveries' };

/** Where the page lives: the Inbound Delivery menu entry has no side in its address. */
function useDeliveryBase() {
  const { deliveryId } = useParams();
  const pathname = useLocation().pathname.replace(/\/$/, '');
  const path = deliveryId
    ? pathname.slice(0, pathname.lastIndexOf('/'))
    : pathname.replace(/\/new$/, '');
  return { path, inbound: path.endsWith('/inbound-delivery') };
}

/** Deliveries (Purchasing and Sales) and Purchasing > Inbound Delivery: the list. */
export function DeliveriesList({
  direction,
  deliveries,
}: {
  direction: Direction;
  deliveries: DeliveryRow[];
}) {
  const { path, inbound } = useDeliveryBase();
  const side = sideTitle(direction);
  const title = inbound ? 'Inbound deliveries' : 'Deliveries';
  const columns: Column<DeliveryRow>[] = [
    { key: 'number', header: 'Delivery', primary: true, render: (d) => d.number },
    { key: 'contract', header: 'Contract', render: (d) => d.contractNumber },
    {
      key: 'partner',
      header: direction === 'purchase' ? 'Vendor' : 'Customer',
      render: (d) => d.partnerName ?? '—',
    },
    {
      key: 'delivered',
      header: 'Delivered ↓',
      render: (d) => <span className="nowrap">{formatDate(d.deliveryDate)}</span>,
    },
    { key: 'container', header: 'Container', render: (d) => d.containerType ?? '—' },
    {
      key: 'nww',
      header: 'NWW',
      unit: 'mt',
      numeric: true,
      render: (d) => formatNumber(d.nwwMt),
    },
    { key: 'lots', header: 'Lots', numeric: true, render: (d) => d.lotCount },
    {
      key: 'status',
      header: 'Status',
      render: (d) => (
        <StatusChip tone={d.status === 'received' ? 'success' : 'warning'}>
          {DELIVERY_STATUS_LABELS[d.status]}
        </StatusChip>
      ),
    },
    {
      key: 'posted',
      header: 'Posted',
      render: (d) => (isBackdated(d.postingDate, d.systemDate) ? 'Backdated' : 'On date'),
    },
  ];
  return (
    <ListPage
      list={inbound ? 'inbound-deliveries' : `deliveries-${direction}`}
      breadcrumb={[{ label: 'Process' }, { label: side }, { label: title }]}
      title={title}
      noun={NOUN}
      summary={(rows) =>
        `${rows.length} ${rows.length === 1 ? 'delivery' : 'deliveries'} · ${formatNumber(totalNwwMt(rows))} mt NWW`
      }
      newTo={`${path}/new`}
      newLabel="New delivery"
      rows={deliveries}
      rules={deliveryRules}
      selects={[
        {
          key: 'contract',
          label: 'Contract',
          allLabel: 'All contracts',
          pick: (d) => ({ value: d.contractId, label: d.contractNumber }),
        },
        {
          key: 'callOff',
          label: 'Call-off',
          allLabel: 'All call-offs',
          pick: (d) => ({ value: d.callOffId, label: d.callOffNumber }),
        },
        {
          key: 'container',
          label: 'Container',
          allLabel: 'All types',
          pick: (d) =>
            d.containerType ? { value: d.containerType, label: d.containerType } : null,
        },
        {
          key: 'status',
          label: 'Status',
          allLabel: 'All statuses',
          pick: (d) => ({ value: d.status, label: DELIVERY_STATUS_LABELS[d.status] }),
        },
      ]}
      search={{
        label: 'Search deliveries',
        placeholder: `Delivery, call-off, contract or ${direction === 'purchase' ? 'vendor' : 'customer'}`,
      }}
      dateLabel="Delivered"
      caption={`${side} ${title.toLowerCase()}`}
      columns={columns}
      rowKey={(d) => d.id}
      rowHref={(d) => `${path}/${encodeURIComponent(d.id)}`}
      rowClassName={(d) => rowClassName({ backtrading: isBackdated(d.postingDate, d.systemDate) })}
      emptyHint="A delivery is booked against a call-off."
    />
  );
}

/** The new delivery form on its own page; saving returns to the list it came from. */
export function DeliveryForm({
  direction,
  callOffs,
  stages,
}: {
  direction: Direction;
  callOffs: CallOff[];
  stages: QualityStage[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  const { path, inbound } = useDeliveryBase();
  const side = sideTitle(direction);
  return (
    <FormPage
      breadcrumb={[
        { label: 'Process' },
        { label: side },
        { label: inbound ? 'Inbound deliveries' : 'Deliveries', to: path },
        { label: 'New delivery' },
      ]}
      title="New delivery"
      listUrl={path}
      formId="delivery-form"
      saveLabel="Save delivery"
      sectionTitle="Delivery"
      hasErrors={Object.keys(errors).length > 0}
      after={
        <>
          <ShipmentReferencesFields references={null} errors={errors} />
          <DeclaredFields declared={null} stages={stages} errors={errors} />
        </>
      }
    >
      <Select
        label="Call-off"
        name="callOffId"
        error={errors.callOffId}
        options={callOffs.map((o) => ({
          value: o.id,
          label: `${o.number} · ${o.quantity} ${o.unit}`,
        }))}
      />
      <Field
        label="Delivery date"
        name="deliveryDate"
        type="date"
        defaultValue={today()}
        error={errors.deliveryDate}
        required
      />
      <Field label="Container type" name="containerType" error={errors.containerType} />
      <PostingDateField testMode={testMode} error={errors.postingDate} />
    </FormPage>
  );
}

/**
 * One delivery (`deliveries/:deliveryId`): what it is, its shipment references and declared figures
 * (edited and saved here) and, once it has lots, the outturn: declared vs the sum of the lots.
 */
export function DeliveryRecord({
  direction,
  delivery,
  totals,
  outturn,
  stages,
}: {
  direction: Direction;
  delivery: Delivery;
  totals: Totals;
  outturn: OutturnRow[] | null;
  stages: QualityStage[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  const { path, inbound } = useDeliveryBase();
  const side = sideTitle(direction);
  const source = delivery.declared.source;
  return (
    <FormPage
      breadcrumb={[
        { label: 'Process' },
        { label: side },
        { label: inbound ? 'Inbound deliveries' : 'Deliveries', to: path },
        { label: delivery.number },
      ]}
      title={`Delivery ${delivery.number}`}
      listUrl={path}
      formId="delivery-declared-form"
      saveLabel="Save delivery"
      sectionTitle="Delivery"
      hasErrors={Object.keys(errors).length > 0}
      after={
        <>
          <ShipmentReferencesFields references={delivery.references} errors={errors} />
          <DeclaredFields declared={delivery.declared} stages={stages} errors={errors} />
          <OutturnSection rows={outturn} lots={totals.lots} />
        </>
      }
    >
      <div className="field">
        <span className="form-field__label">Contract · call-off</span>
        <span>
          {delivery.contractNumber} · {delivery.callOffNumber}
        </span>
      </div>
      <div className="field">
        <span className="form-field__label">Delivered</span>
        <span>{formatDate(delivery.deliveryDate)}</span>
      </div>
      <div className="field">
        <span className="form-field__label">Container type</span>
        <span>{delivery.containerType ?? '—'}</span>
      </div>
      <div className="field">
        <span className="form-field__label">Declared source</span>
        <span>{source ? DECLARED_SOURCE_LABELS[source] : 'Not set'}</span>
      </div>
      <PostingDateField testMode={testMode} error={errors.postingDate} />
    </FormPage>
  );
}
