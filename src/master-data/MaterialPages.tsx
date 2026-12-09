import { useState } from 'react';
import { elements } from '../books/elements';
import { uomOptions } from '../books/lists';
import type { Column } from '../ui/DataTable';
import { formatNumber } from '../ui/format';
import { ListPage } from '../ui/ListPage';
import type { ListRules } from '../ui/list-view';
import {
  CardField,
  CardSelect,
  CardStack,
  CreateForm,
  InfoCard,
  RecordHeader,
  RecordMenu,
  RecordPageShell,
  type CardValue,
  type Errors,
} from '../ui/RecordCards';
import { fieldError, tabsWithErrors } from '../ui/RecordPage';
import { ContractCards } from './ContractCards';
import { METALS, metalOptions } from './metals';
import type { AnalysisLine, MaterialDetail, MaterialRow } from './materials';
import type { RelatedContract } from './related-contracts';
import { TypicalAnalysis } from './TypicalAnalysis';
import { TypicalAnalysisTable, useTypicalAnalysis } from './TypicalAnalysisEditor';

export const MATERIALS_URL = '/master-data/materials';

/** Newest first by the creation time of the material (code breaks a tie). */
export const materialRules: ListRules<MaterialRow> = {
  searchText: (m) => [m.code, m.name, m.metal, ...m.payableMetals],
  selects: { metal: (m) => m.metal, payable: (m) => m.payableMetals },
  dateOf: (m) => m.createdAt,
  stampOf: (m) => m.code,
};

/** The form fields of each card, so an error on one of them opens that card. */
export const materialCardFields = {
  general: [
    'code',
    'name',
    'metal',
    'internalNumber',
    'productFamily',
    'subgroup',
    'payableMetals',
  ],
  stock: ['stockUom', 'minStock', 'minReorder', 'leadTimeDays'],
  analysis: ['typicalAnalysis'],
} as const;

type CardId = keyof typeof materialCardFields;

/** The body the update API takes, from the stored material: a card's Save lays its fields over this. */
export function materialBody(m: MaterialDetail): Record<string, unknown> {
  return {
    code: m.code,
    name: m.name,
    metal: m.metal,
    internalNumber: m.internalNumber ?? '',
    productFamily: m.productFamily ?? '',
    subgroup: m.subgroup ?? '',
    payableMetals: m.payableMetals,
    typicalAnalysis: m.typicalAnalysis,
    stockUom: m.stockUom,
    minStock: m.minStock ?? '',
    leadTimeDays: m.leadTimeDays === null ? '' : m.leadTimeDays,
    minReorder: m.minReorder ?? '',
  };
}

function parseLines(json: string | undefined): unknown[] {
  try {
    const parsed: unknown = JSON.parse(json ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** What a material form (or one card of it) sent, as API body fields: only the fields that were sent. */
export function materialFields(values: Record<string, string>): Record<string, unknown> {
  const { payableMetals, typicalAnalysis, ...rest } = values;
  const body: Record<string, unknown> = { ...rest };
  if (payableMetals !== undefined) {
    body.payableMetals = payableMetals
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((symbol) => symbol.charAt(0).toUpperCase() + symbol.slice(1).toLowerCase());
  }
  if (typicalAnalysis !== undefined) body.typicalAnalysis = parseLines(typicalAnalysis);
  return body;
}

/** The Materials list of the standard: 10 most recent, search, metal and payable metal filters. */
export function MaterialsList({ materials }: { materials: MaterialRow[] }) {
  const columns: Column<MaterialRow>[] = [
    { key: 'code', header: 'Code', primary: true, render: (m) => m.code },
    { key: 'name', header: 'Name', render: (m) => m.name },
    { key: 'metal', header: 'Metal', render: (m) => m.metal },
    { key: 'payable', header: 'Payable metals', render: (m) => m.payableMetals.join(', ') },
    {
      key: 'analysis',
      header: 'Typical analysis',
      render: (m) => <TypicalAnalysis lines={m.typicalAnalysis} />,
    },
  ];
  return (
    <ListPage
      list="materials"
      breadcrumb={[{ label: 'Master data' }, { label: 'Materials' }]}
      title="Materials"
      noun={{ singular: 'material', plural: 'materials' }}
      summary={(rows) => `${rows.length} ${rows.length === 1 ? 'material' : 'materials'}`}
      newTo={`${MATERIALS_URL}/new`}
      newLabel="New material"
      rows={materials}
      rules={materialRules}
      selects={[
        {
          key: 'metal',
          label: 'Metal',
          allLabel: 'All metals',
          pick: (m) => ({ value: m.metal, label: m.metal }),
        },
        {
          key: 'payable',
          label: 'Payable metal',
          allLabel: 'All payable metals',
          pick: (m) => m.payableMetals.map((symbol) => ({ value: symbol, label: symbol })),
        },
      ]}
      search={{ label: 'Search materials', placeholder: 'Code, name or metal' }}
      caption="Materials"
      columns={columns}
      rowKey={(m) => m.id}
      rowHref={(m) => `${MATERIALS_URL}/${m.id}`}
      emptyHint="A material is picked on every contract item."
    />
  );
}

const uomLabel = (uom: string) => uomOptions.find((u) => u.value === uom)?.label ?? uom;

/** The metals a material can pay for, as "Ni · Nickel" (alphabetical by name). */
const payableChoices = METALS.flatMap((name) => {
  const element = elements.find((e) => e.name === name);
  return element ? [{ symbol: element.symbol, label: `${element.symbol} · ${name}` }] : [];
});

/** Payable metals as toggle chips; submitted as the hidden field `payableMetals` ("Ni, Co"). */
function PayableMetalChips({ initial, error }: { initial: string[]; error?: string | undefined }) {
  const [chosen, setChosen] = useState<string[]>(initial);
  const choices = [
    ...payableChoices,
    ...initial
      .filter((s) => !payableChoices.some((c) => c.symbol === s))
      .map((symbol) => ({ symbol, label: symbol })),
  ];
  const toggle = (symbol: string) =>
    setChosen((all) => (all.includes(symbol) ? all.filter((s) => s !== symbol) : [...all, symbol]));
  return (
    <fieldset className="mdr-fieldset mdr-span">
      <legend>Payable metals</legend>
      <input type="hidden" name="payableMetals" value={chosen.join(', ')} />
      <div className="mdr-chips">
        {choices.map((c) => (
          <label
            key={c.symbol}
            className={
              chosen.includes(c.symbol) ? 'mdr-togglechip mdr-togglechip--on' : 'mdr-togglechip'
            }
          >
            <input
              type="checkbox"
              checked={chosen.includes(c.symbol)}
              onChange={() => toggle(c.symbol)}
            />
            {c.label}
          </label>
        ))}
      </div>
      {error && <small className="field__error">{error}</small>}
    </fieldset>
  );
}

function materialEdit(card: Exclude<CardId, 'analysis'>, m: MaterialDetail | null, errors: Errors) {
  if (card === 'general') {
    return (
      <>
        <CardField label="Code" name="code" defaultValue={m?.code} error={errors.code} />
        <CardField label="Name" name="name" defaultValue={m?.name} error={errors.name} />
        <CardSelect
          label="Metal"
          name="metal"
          defaultValue={m?.metal}
          options={metalOptions}
          blank="Choose a metal"
          error={errors.metal}
        />
        <CardField
          label="Internal number"
          name="internalNumber"
          defaultValue={m?.internalNumber}
          placeholder="Optional"
          error={errors.internalNumber}
        />
        <CardField
          label="Product family"
          name="productFamily"
          defaultValue={m?.productFamily}
          placeholder="e.g. Ni"
          error={errors.productFamily}
        />
        <CardField
          label="Subgroup"
          name="subgroup"
          defaultValue={m?.subgroup}
          placeholder="e.g. Int"
          error={errors.subgroup}
        />
        <PayableMetalChips
          initial={m?.payableMetals ?? []}
          error={fieldError(errors, 'payableMetals')}
        />
      </>
    );
  }
  return (
    <>
      <CardSelect
        label="Stock unit"
        name="stockUom"
        defaultValue={m?.stockUom ?? 'kg'}
        options={uomOptions}
        error={errors.stockUom}
      />
      <CardField
        label="Min stock"
        name="minStock"
        defaultValue={m?.minStock}
        placeholder="e.g. 750,000"
        error={errors.minStock}
      />
      <CardField
        label="Min re-order"
        name="minReorder"
        defaultValue={m?.minReorder}
        placeholder="e.g. 750,000"
        error={errors.minReorder}
      />
      <CardField
        label="Standard lead time (days)"
        name="leadTimeDays"
        defaultValue={m?.leadTimeDays?.toString()}
        placeholder="e.g. 90"
        error={errors.leadTimeDays}
      />
      <label className="mdr-check">
        <input type="checkbox" disabled checked={false} readOnly />
        Dangerous goods
        <small className="mdr-hint">Not available yet</small>
      </label>
    </>
  );
}

/** The Typical analysis card: its table and "+ Add element" share one list of rows. */
function AnalysisCard({
  material,
  editing,
  onEdit,
  onClose,
  errors,
  create = false,
}: {
  material: MaterialDetail | null;
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
  errors: Errors;
  create?: boolean;
}) {
  const state = useTypicalAnalysis(material?.typicalAnalysis ?? []);
  const lines = material?.typicalAnalysis ?? [];
  const values: CardValue[] = lines.map((l: AnalysisLine) => ({
    label: `${l.element} · ${l.basis}`,
    value: `${formatNumber(l.percentage)} %`,
  }));
  return (
    <InfoCard
      cardId="analysis"
      title="Typical analysis"
      recordId={material?.id}
      values={values.length > 0 ? values : [{ label: 'Typical analysis', value: null }]}
      editing={editing}
      create={create}
      onEdit={onEdit}
      onClose={() => {
        state.reset();
        onClose();
      }}
      errors={errors}
      editFooter={
        <button type="button" className="mdr-button" onClick={state.add}>
          + Add element
        </button>
      }
      edit={(shown) => (
        <div className="mdr-span">
          <TypicalAnalysisTable state={state} error={fieldError(shown, 'typicalAnalysis')} />
        </div>
      )}
    />
  );
}

/**
 * One material on a full-width record page: the menu General / Used in contracts. General stacks
 * three cards (General, Stock and planning, Typical analysis); Edit opens one of them as a form. A
 * new material is one create form with the same three cards open.
 */
export function MaterialRecord({
  material,
  contracts = [],
  errors = {},
}: {
  material: MaterialDetail | null;
  contracts?: RelatedContract[];
  errors?: Errors;
}) {
  const firstError = [...tabsWithErrors(errors, materialCardFields)][0] ?? null;
  const [editing, setEditing] = useState<string | null>(firstError);
  const [menu, setMenu] = useState<'general' | 'related'>('general');

  if (!material) {
    return (
      <RecordPageShell>
        <RecordHeader section="Materials" sectionUrl={MATERIALS_URL} title="New material" />
        <CreateForm
          formId="material-form"
          createLabel="Create material"
          cancelTo={MATERIALS_URL}
          hasErrors={Object.keys(errors).length > 0}
        >
          <InfoCard
            cardId="general"
            title="General"
            values={[]}
            editing
            create
            onEdit={() => undefined}
            onClose={() => undefined}
            errors={errors}
            edit={(shown) => materialEdit('general', null, shown)}
          />
          <InfoCard
            cardId="stock"
            title="Stock and planning"
            values={[]}
            editing
            create
            onEdit={() => undefined}
            onClose={() => undefined}
            errors={errors}
            edit={(shown) => materialEdit('stock', null, shown)}
          />
          <AnalysisCard
            material={null}
            editing
            create
            onEdit={() => undefined}
            onClose={() => undefined}
            errors={errors}
          />
        </CreateForm>
      </RecordPageShell>
    );
  }

  const minimums = [material.minStock, material.minReorder];
  const general: CardValue[] = [
    { label: 'Code', value: material.code },
    { label: 'Metal', value: material.metal },
    {
      label: 'Product family · subgroup',
      value: [material.productFamily, material.subgroup].filter(Boolean).join(' · '),
    },
    { label: 'Payable metals', value: material.payableMetals.join(', ') },
  ];
  const stock: CardValue[] = [
    { label: 'Stock unit', value: uomLabel(material.stockUom) },
    {
      label: 'Min stock · min re-order',
      value: minimums.some(Boolean)
        ? minimums.map((v) => (v ? formatNumber(v) : '—')).join(' · ')
        : null,
    },
    {
      label: 'Standard lead time',
      value: material.leadTimeDays === null ? null : `${material.leadTimeDays} days`,
    },
    { label: 'Dangerous goods', value: material.dangerousGoods ? 'Yes' : 'No' },
  ];
  const own = (card: CardId) => (editing === card ? errors : {});
  return (
    <RecordPageShell>
      <RecordHeader
        section="Materials"
        sectionUrl={MATERIALS_URL}
        title={material.name}
        code={material.code}
      />
      <RecordMenu
        label="Material"
        related="Used in contracts"
        active={menu}
        onChange={(id) => {
          setMenu(id);
          setEditing(null);
        }}
        errorOn={menu === 'related' && firstError !== null}
      />
      {menu === 'general' ? (
        <CardStack>
          <InfoCard
            cardId="general"
            title="General"
            recordId={material.id}
            values={general}
            editing={editing === 'general'}
            onEdit={() => setEditing('general')}
            onClose={() => setEditing(null)}
            errors={own('general')}
            edit={(shown) => materialEdit('general', material, shown)}
          />
          <InfoCard
            cardId="stock"
            title="Stock and planning"
            recordId={material.id}
            values={stock}
            editing={editing === 'stock'}
            onEdit={() => setEditing('stock')}
            onClose={() => setEditing(null)}
            errors={own('stock')}
            edit={(shown) => materialEdit('stock', material, shown)}
          />
          <AnalysisCard
            material={material}
            editing={editing === 'analysis'}
            onEdit={() => setEditing('analysis')}
            onClose={() => setEditing(null)}
            errors={own('analysis')}
          />
        </CardStack>
      ) : (
        <ContractCards
          contracts={contracts}
          show="partner"
          empty="This material is not used in a contract yet."
        />
      )}
    </RecordPageShell>
  );
}
