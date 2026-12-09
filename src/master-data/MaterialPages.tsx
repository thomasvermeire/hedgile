import { Form } from 'react-router';
import { uomOptions } from '../books/lists';
import { Combobox } from '../ui/Combobox';
import type { Column } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { FormSection } from '../ui/FormTemplate';
import { ListPage } from '../ui/ListPage';
import type { ListRules } from '../ui/list-view';
import { Lock } from '../ui/Lock';
import { fieldError, RecordPage, tabsWithErrors } from '../ui/RecordPage';
import { metalOptions } from './metals';
import type { MaterialDetail, MaterialRow } from './materials';
import { TypicalAnalysis } from './TypicalAnalysis';
import { TypicalAnalysisEditor } from './TypicalAnalysisEditor';

type Errors = Partial<Record<string, string>>;

export const MATERIALS_URL = '/master-data/materials';

/** Newest first by the creation time of the material (code breaks a tie). */
export const materialRules: ListRules<MaterialRow> = {
  searchText: (m) => [m.code, m.name, m.metal, ...m.payableMetals],
  selects: { metal: (m) => m.metal, payable: (m) => m.payableMetals },
  dateOf: (m) => m.createdAt,
  stampOf: (m) => m.code,
};

/** The form fields of each tab, so an error on one of them marks its tab. */
export const materialTabFields = {
  general: [
    'code',
    'name',
    'metal',
    'internalNumber',
    'productFamily',
    'subgroup',
    'payableMetals',
    'stockUom',
    'minStock',
    'leadTimeDays',
    'minReorder',
  ],
  analysis: ['typicalAnalysis'],
} as const;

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

/** One material on a full-width record page: General and Typical analysis tabs. */
export function MaterialRecord({
  material,
  errors = {},
}: {
  material: MaterialDetail | null;
  errors?: Errors;
}) {
  const marked = tabsWithErrors(errors, materialTabFields);
  const title = material ? material.name : 'New material';
  return (
    <Form method="post" id="material-form" noValidate key={material?.id ?? 'new'}>
      {material && <input type="hidden" name="id" value={material.id} />}
      <RecordPage
        breadcrumb={[
          { label: 'Master data' },
          { label: 'Materials', to: MATERIALS_URL },
          { label: title },
        ]}
        title={title}
        listUrl={MATERIALS_URL}
        formId="material-form"
        saveLabel={material ? 'Save changes' : 'Create material'}
        hasErrors={Object.keys(errors).length > 0}
        {...(material
          ? {
              summary: [
                { label: 'Code', value: material.code },
                { label: 'Metal', value: material.metal },
                { label: 'Payable metals', value: material.payableMetals.join(', ') || 'None' },
              ],
            }
          : {})}
        tabs={[
          { id: 'general', label: 'General', hasError: marked.has('general') },
          { id: 'analysis', label: 'Typical analysis', hasError: marked.has('analysis') },
        ]}
        panel={(id) =>
          id === 'general' ? (
            <FormSection title="General">
              <Field
                label="Code"
                name="code"
                defaultValue={material?.code}
                error={errors.code}
                required
              />
              <Field
                label="Name"
                name="name"
                defaultValue={material?.name}
                error={errors.name}
                required
              />
              <div>
                <Combobox
                  label="Metal"
                  name="metal"
                  options={metalOptions}
                  defaultValue={material?.metal}
                  placeholder="Type to search, e.g. kel"
                  required
                />
                {errors.metal && <p className="field__error">{errors.metal}</p>}
              </div>
              <Field
                label="Internal number"
                name="internalNumber"
                defaultValue={material?.internalNumber}
                error={errors.internalNumber}
                placeholder="M-0001"
              />
              <Field
                label="Product family"
                name="productFamily"
                defaultValue={material?.productFamily}
                placeholder="Ni"
              />
              <Field
                label="Subgroup"
                name="subgroup"
                defaultValue={material?.subgroup}
                placeholder="Int"
              />
              <Field
                label="Payable metals (symbols, separated by commas)"
                name="payableMetals"
                defaultValue={material?.payableMetals.join(', ')}
                error={fieldError(errors, 'payableMetals')}
                placeholder="Ni, Co"
              />
              <Combobox
                label="Stock unit"
                name="stockUom"
                options={uomOptions}
                defaultValue={material?.stockUom ?? 'kg'}
              />
              <Field
                label="Min stock"
                name="minStock"
                defaultValue={material?.minStock}
                error={errors.minStock}
                placeholder="750000"
              />
              <Field
                label="Standard lead time (days)"
                name="leadTimeDays"
                defaultValue={material?.leadTimeDays?.toString()}
                error={errors.leadTimeDays}
                placeholder="90"
              />
              <Field
                label="Min re-order"
                name="minReorder"
                defaultValue={material?.minReorder}
                error={errors.minReorder}
                placeholder="750000"
              />
              <p>
                Dangerous goods <Lock label="Dangerous goods is not available yet" />
              </p>
            </FormSection>
          ) : (
            <FormSection
              title="Typical analysis"
              columns={1}
              note="Shown as quality stage TA; a contract item starts from it. Each element has its basis: NWW (wet) or NDW (dry)."
            >
              <TypicalAnalysisEditor
                initial={material?.typicalAnalysis ?? []}
                error={fieldError(errors, 'typicalAnalysis')}
              />
            </FormSection>
          )
        }
      />
    </Form>
  );
}
