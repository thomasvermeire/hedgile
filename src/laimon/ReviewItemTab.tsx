import { useState, type ReactNode } from 'react';
import {
  quantityBasisLabels,
  quantityBases,
  toleranceHolderLabels,
  toleranceHolders,
} from '../contracts/contracts';
import { Select } from '../deliveries/ProcessPages';
import { Field } from '../ui/Field';
import { units } from '../units/units';
import type { ConfirmOptions } from './ConfirmDocumentFields';
import type { AnalysisDraftLine } from './contract-draft';
import { allEmpty, limitText, quantityText, toleranceText } from './review-lines';
import {
  ReviewCard,
  ReviewLine,
  ReviewRow,
  useKeyedRows,
  type ReviewEnv,
  type Values,
} from './ReviewLine';

interface WithTypical {
  typicalAnalysis?: { element: string; percentage: string }[];
}

/** The material's typical percentage of an element (what the contract's limits are laid over). */
function typicalOf(options: ConfirmOptions, materialId: string, element: string): string {
  const material = options.materials.find((m) => m.id === materialId) as
    (ConfirmOptions['materials'][number] & WithTypical) | undefined;
  const line = material?.typicalAnalysis?.find(
    (l) => l.element.toLowerCase() === element.trim().toLowerCase()
  );
  return line ? line.percentage : '';
}

const MOISTURE = 'H2O';

function Head({ children }: { children: ReactNode }) {
  return <th scope="col">{children}</th>;
}

/**
 * The Item and quality tab of a contract draft in review mode: the item, the contractual analysis and
 * the delivery maximum per container type, each a card of read-only lines with a pencil.
 */
export function ItemTab({
  env,
  options,
  starts,
  flagged,
  analysis,
  analysisFlagged,
  pills,
}: {
  env: ReviewEnv;
  options: ConfirmOptions;
  /** What each form field starts with (from the draft). */
  starts: Record<string, string>;
  /** Is any of these form fields to check? */
  flagged: (names: readonly string[]) => boolean;
  analysis: readonly AnalysisDraftLine[];
  analysisFlagged: boolean;
  pills: { item: ReactNode; quality: ReactNode };
}) {
  const start = (name: string) => starts[name] ?? '';
  const [materialId, setMaterialId] = useState(start('materialId'));
  const materialValues: Values = { materialId: start('materialId') };
  const quantityValues: Values = {
    quantity: start('quantity'),
    unit: start('unit'),
    quantityBasis: start('quantityBasis'),
    quantityBasisElement: start('quantityBasisElement'),
  };
  const toleranceValues: Values = {
    tolerancePct: start('tolerancePct'),
    toleranceOption: start('toleranceOption'),
  };
  const same = (name: string) => ({ [name]: name });
  const materialName = (id: string) => {
    const m = options.materials.find((o) => o.id === id);
    return m ? `${m.code} · ${m.name}` : '';
  };

  const quality = useKeyedRows<Values>(analysis.map((l) => ({ ...l })));
  const containers = useKeyedRows<Values>([]);
  const hasMoisture = quality.rows.some((r) => r.line.element?.toUpperCase() === MOISTURE);

  return (
    <>
      <ReviewCard
        title="Item"
        subtitle="The material bought and the agreed quantity."
        pill={pills.item}
      >
        <ReviewLine
          label="Material"
          names={same('materialId')}
          initial={materialValues}
          openAtStart={allEmpty(materialValues) || flagged(['materialId'])}
          errorKeys={['materialId', 'items.0.materialId']}
          display={(v) => materialName(v.materialId ?? '')}
          onSaved={(v) => setMaterialId(v.materialId ?? '')}
          edit={(v) => (
            <Select
              label="Material"
              name="materialId"
              defaultValue={v.materialId ?? ''}
              error={env.error('materialId', 'items.0.materialId')}
              options={options.materials.map((m) => ({
                value: m.id,
                label: `${m.code} · ${m.name}`,
              }))}
            />
          )}
        />
        <ReviewLine
          label="Quantity"
          names={{
            quantity: 'quantity',
            unit: 'unit',
            quantityBasis: 'quantityBasis',
            quantityBasisElement: 'quantityBasisElement',
          }}
          initial={quantityValues}
          openAtStart={
            allEmpty(quantityValues) ||
            flagged(['quantity', 'unit', 'quantityBasis', 'quantityBasisElement'])
          }
          errorKeys={[
            'quantity',
            'items.0.quantity',
            'unit',
            'items.0.unit',
            'items.0.quantityBasis',
            'items.0.quantityBasisElement',
          ]}
          display={quantityText}
          edit={(v) => (
            <>
              <Field
                label="Quantity"
                name="quantity"
                defaultValue={v.quantity}
                error={env.error('quantity', 'items.0.quantity')}
              />
              <Select
                label="Unit"
                name="unit"
                defaultValue={v.unit ?? ''}
                error={env.error('unit', 'items.0.unit')}
                options={units.map((u) => ({ value: u, label: u }))}
              />
              <Select
                label="Quantity basis"
                name="quantityBasis"
                defaultValue={v.quantityBasis ?? ''}
                error={env.error('items.0.quantityBasis')}
                options={quantityBases.map((b) => ({ value: b, label: quantityBasisLabels[b] }))}
              />
              <Field
                label="Element of the contained metal"
                name="quantityBasisElement"
                defaultValue={v.quantityBasisElement}
                error={env.error('items.0.quantityBasisElement')}
              />
            </>
          )}
        />
        <ReviewLine
          label="Tolerance"
          names={{ tolerancePct: 'tolerancePct', toleranceOption: 'toleranceOption' }}
          initial={toleranceValues}
          openAtStart={allEmpty(toleranceValues) || flagged(['tolerancePct', 'toleranceOption'])}
          errorKeys={['tolerancePct', 'items.0.tolerancePct', 'items.0.toleranceOption']}
          display={toleranceText}
          edit={(v) => (
            <>
              <Field
                label="Tolerance %"
                name="tolerancePct"
                defaultValue={v.tolerancePct}
                error={env.error('tolerancePct', 'items.0.tolerancePct')}
              />
              <Select
                label="Tolerance option holder"
                name="toleranceOption"
                defaultValue={v.toleranceOption ?? ''}
                error={env.error('items.0.toleranceOption')}
                options={toleranceHolders.map((h) => ({
                  value: h,
                  label: toleranceHolderLabels[h],
                }))}
              />
            </>
          )}
        />
      </ReviewCard>

      <ReviewCard
        title="Quality · contractual analysis"
        subtitle="Limits per element, in %, laid over the material's typical analysis. Moisture is H2O."
        pill={pills.quality}
      >
        {quality.rows.length > 0 && (
          <table className="rv-table">
            <thead>
              <tr>
                <Head>Element</Head>
                <Head>Typical %</Head>
                <Head>Min %</Head>
                <Head>Max %</Head>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {quality.rows.map(({ key, line, fresh }, n) => {
                const label = line.element ? line.element : `analysis line ${n + 1}`;
                return (
                  <ReviewRow
                    key={key}
                    prefix="analysis"
                    index={n}
                    fields={['element', 'min', 'max']}
                    initial={line}
                    fresh={fresh}
                    openAtStart={analysisFlagged || allEmpty(line)}
                    errorKeys={[
                      `analysis.${n}.element`,
                      `analysis.${n}.min`,
                      `analysis.${n}.max`,
                      `items.0.quality.${n}`,
                    ]}
                    label={label}
                    columns={5}
                    cells={(v) => [
                      v.element,
                      typicalOf(options, materialId, v.element ?? '') || '—',
                      limitText(v.min),
                      limitText(v.max),
                    ]}
                    edit={(v, nameOf) => (
                      <>
                        <Field
                          label="Element"
                          name={nameOf('element')}
                          defaultValue={v.element}
                          error={env.error(`analysis.${n}.element`)}
                        />
                        <Field
                          label="Minimum %"
                          name={nameOf('min')}
                          defaultValue={v.min}
                          error={env.error(`analysis.${n}.min`)}
                        />
                        <Field
                          label="Maximum %"
                          name={nameOf('max')}
                          defaultValue={v.max}
                          error={env.error(`analysis.${n}.max`)}
                        />
                      </>
                    )}
                    onRemove={() => quality.remove(key)}
                  />
                );
              })}
            </tbody>
          </table>
        )}
        {quality.rows.length === 0 && <p className="muted rv-empty">No limits per element.</p>}
        <div className="rv-card__add">
          <button
            type="button"
            className="button"
            onClick={() => quality.add({ element: '', min: '', max: '' })}
          >
            + Add element
          </button>
          {!hasMoisture && (
            <button
              type="button"
              className="button"
              onClick={() => quality.add({ element: MOISTURE, min: '', max: '' })}
            >
              + Add moisture (H2O)
            </button>
          )}
        </div>
      </ReviewCard>

      <ReviewCard
        title="Delivery maximum per container type"
        subtitle="Most WMT allowed in one container of each type."
      >
        {env.error('containerLimits') && (
          <p className="field__error" role="alert">
            {env.error('containerLimits')}
          </p>
        )}
        {containers.rows.length > 0 ? (
          <table className="rv-table">
            <thead>
              <tr>
                <Head>Container type</Head>
                <Head>Max WMT</Head>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {containers.rows.map(({ key, line, fresh }, n) => (
                <ReviewRow
                  key={key}
                  prefix="container"
                  index={n}
                  fields={['containerType', 'maxWmt']}
                  initial={line}
                  fresh={fresh}
                  openAtStart={allEmpty(line)}
                  errorKeys={[`containerLimits.${n}.containerType`, `containerLimits.${n}.maxWmt`]}
                  label={line.containerType || `container type ${n + 1}`}
                  columns={3}
                  cells={(v) => [v.containerType, v.maxWmt]}
                  edit={(v, nameOf) => (
                    <>
                      <Field
                        label="Container type"
                        name={nameOf('containerType')}
                        defaultValue={v.containerType}
                        error={env.error(`containerLimits.${n}.containerType`)}
                      />
                      <Field
                        label="Max WMT"
                        name={nameOf('maxWmt')}
                        defaultValue={v.maxWmt}
                        error={env.error(`containerLimits.${n}.maxWmt`)}
                      />
                    </>
                  )}
                  onRemove={() => containers.remove(key)}
                />
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted rv-empty">No container limits.</p>
        )}
        <div className="rv-card__add">
          <button
            type="button"
            className="button"
            onClick={() => containers.add({ containerType: '', maxWmt: '' })}
          >
            + Add container type
          </button>
        </div>
      </ReviewCard>
    </>
  );
}
