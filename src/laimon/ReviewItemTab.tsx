import { useState, type ReactNode } from 'react';
import {
  quantityBasisLabels,
  quantityBases,
  toleranceHolderLabels,
  toleranceHolders,
} from '../contracts/contracts';
import { Select } from '../deliveries/ProcessPages';
import { countryOptions } from '../ui/countries';
import { Field } from '../ui/Field';
import { units } from '../units/units';
import type { ConfirmOptions } from './ConfirmDocumentFields';
import type { AnalysisDraftLine } from './contract-draft';
import { allEmpty, limitText, originLineText, quantityText, toleranceText } from './review-lines';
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
const MOISTURE_BASIS = 'NWW';

/** What a saved contract adds to the item tab: its stored quality lines, container limits and spec. */
export interface SavedItem {
  qualitySpec: string;
  /** Rows of the contract's quality (element, basis, percentage = typical, minPct, maxPct). */
  quality: Values[];
  containers: Values[];
}

const QUALITY_FIELDS = [
  'element',
  'basis',
  'percentage',
  'minPct',
  'maxPct',
  'contractualPct',
] as const;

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
  analysis = [],
  analysisFlagged = false,
  pills,
  saved,
}: {
  env: ReviewEnv;
  options: ConfirmOptions;
  /** What each form field starts with (from the draft). */
  starts: Record<string, string>;
  /** Is any of these form fields to check? */
  flagged: (names: readonly string[]) => boolean;
  analysis?: readonly AnalysisDraftLine[];
  analysisFlagged?: boolean;
  pills?: { item?: ReactNode; quality?: ReactNode };
  /** A saved contract: its quality lines are the contract's own and its container limits are posted as `limit.N.*`. */
  saved?: SavedItem;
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
  const originValues: Values = {
    originCountry: start('originCountry'),
    originText: start('originText'),
  };
  const same = (name: string) => ({ [name]: name });
  const materialName = (id: string) => {
    const m = options.materials.find((o) => o.id === id);
    return m ? `${m.code} · ${m.name}` : '';
  };

  const quality = useKeyedRows<Values>(
    saved ? saved.quality.map((l) => ({ ...l })) : analysis.map((l) => ({ ...l }))
  );
  const containers = useKeyedRows<Values>(saved ? saved.containers.map((l) => ({ ...l })) : []);
  const hasMoisture = quality.rows.some((r) => r.line.element?.toUpperCase() === MOISTURE);
  const qualityFields = saved ? QUALITY_FIELDS : (['element', 'min', 'max', 'value'] as const);
  const minOf = (v: Values) => (saved ? v.minPct : v.min);
  const maxOf = (v: Values) => (saved ? v.maxPct : v.max);
  const valueOf = (v: Values) => (saved ? v.contractualPct : v.value);
  const containerPrefix = saved ? 'limit' : 'container';
  const blankQuality = (element: string): Values =>
    saved
      ? {
          element,
          basis: element.toUpperCase() === MOISTURE ? MOISTURE_BASIS : 'NDW',
          percentage: '',
          minPct: '',
          maxPct: '',
          contractualPct: '',
        }
      : { element, min: '', max: '', value: '' };

  return (
    <>
      <ReviewCard
        title="Item"
        subtitle="The material bought and the agreed quantity."
        pill={pills?.item}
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
            (quantityValues.quantity ?? '').trim() === '' ||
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
        <ReviewLine
          label="Country of origin"
          hint="ISO country and the text as printed"
          names={{ originCountry: 'originCountry', originText: 'originText' }}
          initial={originValues}
          openAtStart={flagged(['originCountry'])}
          errorKeys={['originCountry', 'originText', 'items.0.originCountry', 'items.0.originText']}
          display={originLineText}
          edit={(v) => (
            <>
              <Select
                label="Country of origin"
                name="originCountry"
                defaultValue={v.originCountry ?? ''}
                error={env.error('originCountry', 'items.0.originCountry')}
                options={[{ value: '', label: 'Not set' }, ...countryOptions(v.originCountry)]}
              />
              <Field
                label="Origin as printed"
                name="originText"
                defaultValue={v.originText}
                error={env.error('originText', 'items.0.originText')}
              />
            </>
          )}
        />
        {saved && (
          <ReviewLine
            label="Quality spec"
            names={same('qualitySpec')}
            initial={{ qualitySpec: saved.qualitySpec }}
            openAtStart={false}
            errorKeys={['qualitySpec', 'items.0.qualitySpec']}
            display={(v) => v.qualitySpec ?? ''}
            edit={(v) => (
              <Field
                label="Quality specification"
                name="qualitySpec"
                defaultValue={v.qualitySpec}
                error={env.error('qualitySpec', 'items.0.qualitySpec')}
              />
            )}
          />
        )}
      </ReviewCard>

      <ReviewCard
        title="Quality · contractual analysis"
        subtitle="Limits per element, in %, laid over the material's typical analysis. Moisture is H2O."
        pill={pills?.quality}
      >
        {quality.rows.length > 0 && (
          <table className="rv-table">
            <thead>
              <tr>
                <Head>Element</Head>
                {saved && <Head>Basis</Head>}
                <Head>Typical %</Head>
                <Head>Min %</Head>
                <Head>Max %</Head>
                <Head>Value %</Head>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {quality.rows.map(({ key, line, fresh }, n) => {
                const label = line.element ? line.element : `analysis line ${n + 1}`;
                return (
                  <ReviewRow
                    key={key}
                    prefix={saved ? 'quality' : 'analysis'}
                    index={n}
                    fields={qualityFields}
                    initial={line}
                    fresh={fresh}
                    openAtStart={(!saved && analysisFlagged) || allEmpty(line)}
                    errorKeys={[
                      `analysis.${n}.element`,
                      `analysis.${n}.min`,
                      `analysis.${n}.max`,
                      `items.0.quality.${n}`,
                      `items.0.quality.${n}.minPct`,
                      `items.0.quality.${n}.maxPct`,
                      `items.0.quality.${n}.percentage`,
                      `items.0.quality.${n}.contractualPct`,
                      `analysis.${n}.value`,
                    ]}
                    label={label}
                    columns={saved ? 7 : 6}
                    cells={(v) => [
                      v.element,
                      ...(saved ? [v.basis || '—'] : []),
                      (saved ? v.percentage : typicalOf(options, materialId, v.element ?? '')) ||
                        '—',
                      limitText(minOf(v)),
                      limitText(maxOf(v)),
                      limitText(valueOf(v)),
                    ]}
                    edit={(v, nameOf) => (
                      <>
                        <Field
                          label="Element"
                          name={nameOf('element')}
                          defaultValue={v.element}
                          error={env.error(`analysis.${n}.element`)}
                        />
                        {saved && (
                          <>
                            <Select
                              label="Basis"
                              name={nameOf('basis')}
                              defaultValue={v.basis ?? 'NDW'}
                              options={['NDW', 'NWW'].map((b) => ({ value: b, label: b }))}
                            />
                            <Field
                              label="Typical %"
                              name={nameOf('percentage')}
                              defaultValue={v.percentage}
                              error={env.error(`items.0.quality.${n}.percentage`)}
                            />
                          </>
                        )}
                        <Field
                          label="Minimum %"
                          name={nameOf(saved ? 'minPct' : 'min')}
                          defaultValue={minOf(v)}
                          error={env.error(`analysis.${n}.min`, `items.0.quality.${n}.minPct`)}
                        />
                        <Field
                          label="Maximum %"
                          name={nameOf(saved ? 'maxPct' : 'max')}
                          defaultValue={maxOf(v)}
                          error={env.error(`analysis.${n}.max`, `items.0.quality.${n}.maxPct`)}
                        />
                        <Field
                          label="Value %"
                          name={nameOf(saved ? 'contractualPct' : 'value')}
                          defaultValue={valueOf(v)}
                          error={env.error(
                            `analysis.${n}.value`,
                            `items.0.quality.${n}.contractualPct`
                          )}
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
          <button type="button" className="button" onClick={() => quality.add(blankQuality(''))}>
            + Add element
          </button>
          {!hasMoisture && (
            <button
              type="button"
              className="button"
              onClick={() => quality.add(blankQuality(MOISTURE))}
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
                  prefix={containerPrefix}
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
