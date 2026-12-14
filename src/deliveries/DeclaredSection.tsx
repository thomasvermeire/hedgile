import { useState } from 'react';
import type { QualityStage } from '../quality/stages';
import { FormSection } from '../ui/FormTemplate';
import { formatNumber } from '../ui/format';
import { units } from '../units/units';
import {
  DECLARED_DEFAULT_STAGE,
  DECLARED_SOURCES,
  DECLARED_SOURCE_LABELS,
  calculateDeclared,
  type DeclaredFigures,
  type OutturnRow,
} from './declared';
import { Select } from './ProcessPages';

type Errors = Partial<Record<string, string>>;

/** How many assay rows the form posts at most (`declaredAssay.N.*`). */
export const MAX_ASSAY_ROWS = 40;

interface AssayRow {
  key: number;
  element: string;
  percentage: string;
}

const isDecimal = (v: string) => /^\d+(\.\d+)?$/.test(v.trim());

/**
 * The declared figures of a delivery inside its form: wet weight with unit and source, H2O %, the quality
 * stage of the declared analysis and one row per assayed element. DMT and the contained metal next to
 * them are live and for display only: the server calculates what is stored.
 */
export function DeclaredFields({
  declared,
  stages,
  errors,
}: {
  declared: DeclaredFigures | null;
  stages: QualityStage[];
  errors: Errors;
}) {
  const [quantity, setQuantity] = useState(declared?.quantity ?? '');
  const [unit, setUnit] = useState<string>(declared?.unit ?? 'mt');
  const [h2o, setH2o] = useState(declared?.h2oPct ?? '');
  const [rows, setRows] = useState<AssayRow[]>(() =>
    (declared?.assays.length ? declared.assays : [{ element: '', percentage: '' }]).map((a, n) => ({
      key: n,
      element: a.element,
      percentage: a.percentage,
    }))
  );
  const active = stages.filter((s) => s.status === 'active');
  const defaultStage =
    declared?.stage?.id ?? active.find((s) => s.code === DECLARED_DEFAULT_STAGE)?.id ?? '';
  const weightUnit = units.find((u) => u === unit);
  const live = calculateDeclared(
    {
      quantity: isDecimal(quantity) && Number(quantity) > 0 ? quantity.trim() : null,
      unit: weightUnit ?? null,
      h2oPct: isDecimal(h2o) && Number(h2o) < 100 ? h2o.trim() : null,
      assays: rows
        .filter((r) => r.element.trim() && isDecimal(r.percentage) && Number(r.percentage) <= 100)
        .map((r) => ({ element: r.element.trim(), percentage: r.percentage.trim() })),
    },
    Object.fromEntries((declared?.assays ?? []).map((a) => [a.element, a.unit]))
  );
  const update = (key: number, patch: Partial<AssayRow>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <FormSection
      title="Declared figures"
      subtitle="What the shipment is declared with until its lots are weighed and sampled. Leave unknown figures empty."
      columns={3}
    >
      <div className="field">
        <label htmlFor="declared-quantity">Declared wet weight (WMT)</label>
        <span className="unit-input">
          <input
            id="declared-quantity"
            name="declaredQuantity"
            inputMode="decimal"
            autoComplete="off"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            aria-invalid={errors.declaredQuantity ? true : undefined}
          />
        </span>
        {errors.declaredQuantity && (
          <p className="field__error" role="alert">
            {errors.declaredQuantity}
          </p>
        )}
      </div>
      <Select
        label="Unit"
        name="declaredUnit"
        defaultValue={unit}
        onChange={setUnit}
        error={errors.declaredUnit}
        options={units.map((u) => ({ value: u, label: u }))}
      />
      <Select
        label="Source"
        name="declaredSource"
        defaultValue={declared?.source ?? ''}
        error={errors.declaredSource}
        options={DECLARED_SOURCES.map((s) => ({ value: s, label: DECLARED_SOURCE_LABELS[s] }))}
      />
      <div className="field">
        <label htmlFor="declared-h2o">Declared H2O %</label>
        <input
          id="declared-h2o"
          name="declaredH2oPct"
          inputMode="decimal"
          autoComplete="off"
          value={h2o}
          onChange={(e) => setH2o(e.target.value)}
          aria-invalid={errors.declaredH2oPct ? true : undefined}
        />
        {errors.declaredH2oPct && (
          <p className="field__error" role="alert">
            {errors.declaredH2oPct}
          </p>
        )}
      </div>
      <Select
        label="Quality stage of the assays"
        name="declaredStageId"
        defaultValue={defaultStage}
        error={errors.declaredStageId}
        options={active.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))}
      />
      <div className="field">
        <span className="form-field__label">DMT (calculated)</span>
        <output className="calculated-value" aria-label="DMT, calculated">
          <strong>{formatNumber(live.dmt)}</strong>{' '}
          <span className="muted">{weightUnit ?? ''}</span>
        </output>
      </div>
      <div className="field declared__assays">
        <div className="data-table">
          <table aria-label="Declared assays">
            <thead>
              <tr>
                <th scope="col">Element</th>
                <th scope="col">Assay % (dry)</th>
                <th scope="col">Contained (calculated)</th>
                <th scope="col">
                  <span className="visually-hidden">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => {
                const calc = live.assays.find((a) => a.element === r.element.trim());
                return (
                  <tr key={r.key}>
                    <td>
                      <input
                        aria-label={`Element ${n + 1}`}
                        name={`declaredAssay.${n}.element`}
                        value={r.element}
                        placeholder="e.g. Ni"
                        onChange={(e) => update(r.key, { element: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Assay % ${n + 1}`}
                        name={`declaredAssay.${n}.percentage`}
                        inputMode="decimal"
                        value={r.percentage}
                        onChange={(e) => update(r.key, { percentage: e.target.value })}
                      />
                      {errors[`declaredAssays.${n}.percentage`] && (
                        <p className="field__error" role="alert">
                          {errors[`declaredAssays.${n}.percentage`]}
                        </p>
                      )}
                      {errors[`declaredAssays.${n}.element`] && (
                        <p className="field__error" role="alert">
                          {errors[`declaredAssays.${n}.element`]}
                        </p>
                      )}
                    </td>
                    <td className="is-numeric">
                      {calc?.quantity ? `${formatNumber(calc.quantity)} ${calc.unit}` : '—'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {errors.declaredAssays && (
          <p className="field__error" role="alert">
            {errors.declaredAssays}
          </p>
        )}
        {rows.length < MAX_ASSAY_ROWS && (
          <button
            type="button"
            className="link-button"
            onClick={() =>
              setRows((all) => [
                ...all,
                { key: Math.max(-1, ...all.map((x) => x.key)) + 1, element: '', percentage: '' },
              ])
            }
          >
            + Add element
          </button>
        )}
      </div>
    </FormSection>
  );
}

/**
 * Declared vs the sum of the lots for WMT, DMT and every element, absolute and in %. Shown once the
 * delivery has lots; before that it says the declared figures drive exposure.
 */
export function OutturnSection({ rows, lots }: { rows: OutturnRow[] | null; lots: number }) {
  if (!rows) {
    return (
      <FormSection title="Outturn" columns={1}>
        <p className="muted">
          No lots yet: the declared contained metal counts in exposure and hedging. Once lots are
          booked they replace it and the outturn compares them with the declaration here.
        </p>
      </FormSection>
    );
  }
  return (
    <FormSection
      title="Outturn"
      subtitle={`Declared against the sum of ${lots} ${lots === 1 ? 'lot' : 'lots'}. The lots drive exposure now.`}
      columns={1}
    >
      <div className="data-table">
        <table aria-label="Outturn: declared vs lots">
          <thead>
            <tr>
              <th scope="col">Figure</th>
              <th scope="col">Unit</th>
              <th scope="col" className="is-numeric">
                Declared
              </th>
              <th scope="col" className="is-numeric">
                Sum of lots
              </th>
              <th scope="col" className="is-numeric">
                Difference
              </th>
              <th scope="col" className="is-numeric">
                Difference %
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                <td>{r.unit}</td>
                <td className="is-numeric">{formatNumber(r.declared)}</td>
                <td className="is-numeric">{formatNumber(r.lots)}</td>
                <td className="is-numeric">{formatNumber(r.difference)}</td>
                <td className="is-numeric">
                  {r.differencePct === null ? '—' : `${formatNumber(r.differencePct)} %`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </FormSection>
  );
}

/** The declared body fields from a delivery form (empty means unknown and is sent as null). */
export function declaredBody(form: FormData) {
  const text = (name: string) => {
    const v = form.get(name);
    return typeof v === 'string' ? v.trim() : '';
  };
  const declaredAssays: { element: string; percentage: string }[] = [];
  for (let n = 0; n < MAX_ASSAY_ROWS; n++) {
    const element = text(`declaredAssay.${n}.element`);
    const percentage = text(`declaredAssay.${n}.percentage`);
    if (element || percentage) declaredAssays.push({ element, percentage });
  }
  const quantity = text('declaredQuantity');
  return {
    declaredQuantity: quantity || null,
    // The unit select always has a value; it only counts with a weight.
    declaredUnit: quantity ? text('declaredUnit') || null : null,
    declaredSource: text('declaredSource') || null,
    declaredH2oPct: text('declaredH2oPct') || null,
    declaredStageId:
      text('declaredH2oPct') || declaredAssays.length > 0 ? text('declaredStageId') || null : null,
    declaredAssays,
  };
}
