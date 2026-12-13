import { useLocation } from 'react-router';
import type { Direction } from '../contracts/contracts';
import { directionLabels } from '../contracts/contracts';
import { isBackdated } from '../posting/dates';
import { units } from '../units/units';
import type { Column } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { formatDate } from '../ui/format';
import { FormPage } from '../ui/FormPage';
import { ListPage } from '../ui/ListPage';
import { PostingDateField } from '../ui/PostingDateField';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { rowClassName } from '../ui/rows';
import { quantityBasisLabels, quantityBases } from '../contracts/contracts';
import { basisShort } from './call-off-basis';
import type { CallOff } from './deliveries';
import { callOffRules } from './list-view';
import { Select, useErrors, useTestMode } from './ProcessPages';
import type { ContractWithItems } from './route';
import { sideTitle } from './urls';

const NOUN = { singular: 'call-off', plural: 'call-offs' };

/** Purchasing > Call-offs and Sales > Call-offs: the list. The form is its own page (`call-offs/new`). */
export function CallOffsList({
  direction,
  callOffs,
}: {
  direction: Direction;
  callOffs: CallOff[];
}) {
  const base = useLocation().pathname.replace(/\/$/, '');
  const side = sideTitle(direction);
  const columns: Column<CallOff>[] = [
    { key: 'number', header: 'Call-off', primary: true, render: (o) => o.number },
    { key: 'contract', header: 'Contract', render: (o) => o.contractNumber },
    {
      key: 'quantity',
      header: 'Quantity',
      numeric: true,
      render: (o) => (
        <ProvenanceValue objectType="call_off" objectId={o.id} field="quantity">
          {o.quantity} {o.unit}
        </ProvenanceValue>
      ),
    },
    {
      key: 'basis',
      header: 'Basis',
      render: (o) => basisShort({ basis: o.quantityBasis, element: o.quantityBasisElement }),
    },
    {
      key: 'date',
      header: 'Call-off date ↓',
      render: (o) => <span className="nowrap">{formatDate(o.callOffDate)}</span>,
    },
    {
      key: 'posted',
      header: 'Posted',
      render: (o) => (isBackdated(o.postingDate, o.systemDate) ? 'Backdated' : 'On date'),
    },
  ];
  return (
    <ListPage
      list={`call-offs-${direction}`}
      breadcrumb={[{ label: 'Process' }, { label: side }, { label: 'Call-offs' }]}
      title="Call-offs"
      noun={NOUN}
      summary={(rows) => `${rows.length} ${rows.length === 1 ? 'call-off' : 'call-offs'}`}
      newTo={`${base}/new`}
      newLabel="New call-off"
      rows={callOffs}
      rules={callOffRules}
      selects={[
        {
          key: 'contract',
          label: 'Contract',
          allLabel: 'All contracts',
          pick: (o) => ({ value: o.contractId, label: o.contractNumber }),
        },
      ]}
      search={{ label: 'Search call-offs', placeholder: 'Call-off or contract' }}
      dateLabel="Call-off date"
      caption={`${side} call-offs`}
      columns={columns}
      rowKey={(o) => o.id}
      rowClassName={(o) => rowClassName({ backtrading: isBackdated(o.postingDate, o.systemDate) })}
      emptyHint="A call-off asks for part of a contract item's quantity."
    />
  );
}

/** The new call-off form on its own page (`call-offs/new`); saving returns to the call-offs list. */
export function CallOffForm({
  direction,
  contracts,
}: {
  direction: Direction;
  contracts: ContractWithItems[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  const listUrl = useLocation().pathname.replace(/\/new\/?$/, '');
  const side = sideTitle(direction);
  return (
    <FormPage
      breadcrumb={[
        { label: 'Process' },
        { label: side },
        { label: 'Call-offs', to: listUrl },
        { label: 'New call-off' },
      ]}
      title="New call-off"
      listUrl={listUrl}
      formId="call-off-form"
      saveLabel="Save call-off"
      sectionTitle="Call-off"
      hasErrors={Object.keys(errors).length > 0}
    >
      <Select
        label={`${directionLabels[direction].singular} item`}
        name="contractItem"
        error={errors.contractId ?? errors.itemId}
        options={contracts.flatMap((c) =>
          c.items.map((i) => ({
            value: `${c.id}|${i.id}`,
            label: `${c.number} · ${i.materialCode} · ${i.quantity} ${i.unit}`,
          }))
        )}
      />
      <Field label="Quantity" name="quantity" error={errors.quantity} required />
      <Select
        label="Unit"
        name="unit"
        defaultValue="mt"
        options={units.map((u) => ({ value: u, label: u }))}
      />
      <Select
        label="Quantity basis"
        name="quantityBasis"
        error={errors.quantityBasis}
        defaultValue=""
        options={[
          { value: '', label: 'Same as the item' },
          ...quantityBases.map((b) => ({ value: b, label: quantityBasisLabels[b] })),
        ]}
      />
      <Field
        label="Basis element (contained metal)"
        name="quantityBasisElement"
        error={errors.quantityBasisElement}
        placeholder="e.g. Ni"
      />
      <Field
        label="Call-off date"
        name="callOffDate"
        type="date"
        error={errors.callOffDate}
        required
      />
      <PostingDateField testMode={testMode} error={errors.postingDate} />
    </FormPage>
  );
}
