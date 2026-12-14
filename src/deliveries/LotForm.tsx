import { useState } from 'react';
import { Form, Link, useActionData, useNavigation } from 'react-router';
import { elements as periodicTable } from '../books/elements';
import type { Direction } from '../contracts/contracts';
import type { SourcePenalty } from '../contracts/penalty-engine';
import { LotRejectionCard } from '../contracts/RejectionPanel';
import type { StorageLocationOption } from '../master-data/plants';
import { today } from '../posting/dates';
import type { ActiveQuality } from '../quality/analysis';
import { add, amount, mul, type Amount } from '../units/decimal';
import { convert, units, type Unit } from '../units/units';
import {
  ContextCard,
  ContextList,
  ContextPanel,
  ProgressBar,
  RecordLayout,
} from '../ui/ContextPanel';
import { StatusChip, type ChipTone } from '../ui/DataTable';
import { formatNumber } from '../ui/format';
import { CalculatedField, DateField, FormField, FormSection, UnitInput } from '../ui/FormTemplate';
import { PageHeader } from '../ui/PageHeader';
import type { AssayStatus, CallOff, Delivery, Lot } from './deliveries';
import {
  ASSAY_LABELS,
  containedKg,
  deliveryContext,
  liveFigures,
  remainingKg,
  toNumber,
  trimmed,
} from './lots-view';
import { useErrors, useTestMode } from './ProcessPages';
import type { ContractWithItems } from './route';
import { lotsUrl, sideTitle } from './urls';

const ASSAY_TONES: Record<AssayStatus, ChipTone> = {
  final: 'success',
  provisional: 'warning',
  awaiting: 'neutral',
};

interface ElementRow {
  key: number;
  element: string;
  percentage: string;
}

/** Where the metal content of the lot comes from, in words. */
function sourceText(lot: Lot | null, quality: ActiveQuality | null): string {
  if (!lot) return 'entered on this lot';
  if (quality?.source === 'analysis' && quality.stage) {
    return `${quality.stage.name} (${quality.stage.code}) of this lot`;
  }
  if (quality?.source === 'contractual' && quality.stage) {
    return `${quality.stage.name} (${quality.stage.code}), the contract's analysis`;
  }
  if (quality?.source === 'typical' && quality.stage) {
    return `${quality.stage.name} (${quality.stage.code}), the material's typical analysis`;
  }
  return 'entered on this lot';
}

/**
 * The create / edit view of a lot (`lots/new`, `lots/:id`): header with Save and Cancel, grouped
 * sections (Origin & dates, Weights, Metal content) and the delivery's context panel. The NDW and the
 * contained kg shown here are live and for display only: the server calculates what is stored.
 * An existing lot's delivery and posting date are read-only (the lot number and its contract follow
 * the delivery; the posting date is the date the receipt counted for).
 */
export function LotForm({
  direction,
  lot,
  lots,
  deliveries,
  callOffs,
  contracts,
  locations,
  quality,
  deliveryId: initialDeliveryId = '',
  savedNumber = null,
  penalty = null,
}: {
  direction: Direction;
  /** The lot being edited; null for a new one. */
  lot: Lot | null;
  lots: Lot[];
  deliveries: Delivery[];
  callOffs: CallOff[];
  contracts: ContractWithItems[];
  locations: StorageLocationOption[];
  quality?: ActiveQuality | null;
  deliveryId?: string;
  /** Number of the lot just saved with "Save & add another". */
  savedNumber?: string | null;
  /** The lot's impurity penalty with its rejection warning and decision; null without a schedule. */
  penalty?: { currency: string; source: SourcePenalty } | null;
}) {
  const errors = useErrors();
  const rejectionErrors =
    useActionData<{ rejectionErrors?: Record<string, string> } | undefined>()?.rejectionErrors ??
    {};
  const testMode = useTestMode();
  const busy = useNavigation().state === 'submitting';
  const editing = lot !== null;
  const side = sideTitle(direction);

  const [deliveryId, setDeliveryId] = useState(lot?.deliveryId ?? initialDeliveryId);
  const [nww, setNww] = useState(lot?.nwwKg ?? '');
  const [unit, setUnit] = useState<Unit>('kg');
  const [h2o, setH2o] = useState(lot?.h2oPct ?? '');
  const [overridden, setOverridden] = useState(lot?.ndwOverridden ?? false);
  const [override, setOverride] = useState(lot?.ndwKg ?? '');
  const [rows, setRows] = useState<ElementRow[]>(() => {
    const given = (lot?.elements ?? []).map((e, key) => ({
      key,
      element: e.element,
      percentage: e.percentage,
    }));
    return given.length > 0 ? given : [{ key: 0, element: '', percentage: '' }];
  });
  const [nextKey, setNextKey] = useState(rows.length);

  const live = liveFigures({ nww, unit, h2oPct: h2o, ndwOverride: overridden ? override : null });
  const ndwKgText = live.ndwKg ? formatNumber(trimmed(live.ndwKg)) : '—';
  // The calculated field shows NDW in the unit chosen for NWW.
  const ndwText = live.ndwKg ? formatNumber(trimmed(unitFromKg(live.ndwKg, unit))) : '—';
  const elementErrors = Object.entries(errors)
    .filter(([key]) => key === 'elements' || key.startsWith('elements.'))
    .map(([, message]) => message);

  const context = deliveryId
    ? deliveryContext(deliveryId, { deliveries, callOffs, contracts, lots }, lot?.id)
    : null;
  const thisKg = live.nwwKg;
  const booked = context ? (thisKg ? sumKg(context.otherKg, thisKg) : context.otherKg) : null;
  const lotCount = context ? context.otherLots + (thisKg ? 1 : 0) : 0;
  const partyLabel = direction === 'purchase' ? 'Vendor' : 'Customer';
  const hasErrors = Object.keys(errors).length > 0;

  function setRow(key: number, patch: Partial<ElementRow>) {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  const title = editing ? lot.number : 'New lot';
  return (
    <>
      <PageHeader
        breadcrumb={[
          { label: 'Process' },
          { label: side },
          { label: 'Lots', to: lotsUrl(direction) },
          { label: title },
        ]}
        title={title}
        badge={
          editing ? (
            <StatusChip tone={ASSAY_TONES[lot.assayStatus]}>
              {ASSAY_LABELS[lot.assayStatus]}
            </StatusChip>
          ) : (
            <StatusChip>Draft</StatusChip>
          )
        }
        action={
          <>
            <Link to={lotsUrl(direction)} className="button">
              Cancel
            </Link>
            <button
              type="submit"
              form="lot-form"
              name="intent"
              value="add"
              className="button"
              disabled={busy}
            >
              Save &amp; add another
            </button>
            <button
              type="submit"
              form="lot-form"
              name="intent"
              value="save"
              className="button button--primary"
              disabled={busy}
            >
              {busy ? 'Saving…' : 'Save lot'}
            </button>
          </>
        }
      />
      {savedNumber && (
        <p className="notice" role="status">
          Lot {savedNumber} saved. Add the next one below.
        </p>
      )}
      {hasErrors && (
        <p className="field__error" role="alert">
          The lot was not saved. Check the fields marked below.
        </p>
      )}
      {editing && penalty ? (
        <LotRejectionCard
          key={`${penalty.source.decision?.systemDate ?? 'none'}`}
          source={penalty.source}
          currency={penalty.currency}
          errors={rejectionErrors}
        />
      ) : null}

      <Form method="post" id="lot-form" noValidate>
        <RecordLayout
          aside={
            <ContextPanel label="Delivery context">
              {context ? (
                <ContextCard eyebrow="Delivery" title={context.delivery.number}>
                  <ContextList
                    items={[
                      {
                        label: 'Contract',
                        value: context.contract ? (
                          <Link
                            to={`/process/${direction === 'purchase' ? 'purchasing' : 'sales'}/contracts/${context.contract.id}`}
                          >
                            {context.delivery.contractNumber}
                          </Link>
                        ) : (
                          context.delivery.contractNumber
                        ),
                      },
                      { label: 'Call-off', value: context.delivery.callOffNumber },
                      { label: partyLabel, value: context.contract?.partnerName ?? '—' },
                      { label: 'Material', value: context.material ?? '—' },
                    ]}
                  />
                  {context.expectedKg && booked ? (
                    <>
                      <p className="context-list__row context-card__total">
                        <span className="muted">Booked incl. this lot</span>
                        <strong>
                          {formatNumber(trimmed(booked))} /{' '}
                          {formatNumber(trimmed(context.expectedKg))} kg
                        </strong>
                      </p>
                      <ProgressBar
                        label="Booked NWW of the call-off quantity"
                        value={toNumber(booked)}
                        max={toNumber(context.expectedKg)}
                      />
                      <p className="muted context-card__foot">
                        {booked.num * context.expectedKg.den > context.expectedKg.num * booked.den
                          ? `${lotCount} ${lotCount === 1 ? 'lot' : 'lots'} · over the call-off quantity by ${formatNumber(trimmed(sumKg(booked, negate(context.expectedKg))))} kg NWW`
                          : `${lotCount} ${lotCount === 1 ? 'lot' : 'lots'} · ${formatNumber(trimmed(remainingKg(context.expectedKg, booked)))} kg NWW still to receive`}
                      </p>
                    </>
                  ) : (
                    <p className="muted context-card__foot">
                      The call-off quantity is not known, so there is nothing to compare with.
                    </p>
                  )}
                </ContextCard>
              ) : (
                <ContextCard eyebrow="Delivery">
                  <p className="muted">
                    Choose a delivery to see its contract, call-off and how much is booked.
                  </p>
                </ContextCard>
              )}
              <ContextCard eyebrow="This lot">
                <ContextList
                  items={[
                    {
                      label: 'NWW',
                      value: `${live.nwwKg ? formatNumber(trimmed(live.nwwKg)) : '—'} kg`,
                    },
                    { label: 'H2O', value: `${h2o.trim() || '—'} %` },
                    { label: 'NDW', value: <strong>{ndwKgText} kg</strong> },
                    ...rows
                      .filter((r) => r.element.trim())
                      .map((r) => {
                        const kg = containedKg(live.ndwKg, r.percentage);
                        return {
                          label: `Contained ${r.element.trim()}`,
                          value: `${kg ? formatNumber(trimmed(kg)) : '—'} kg`,
                        };
                      }),
                  ]}
                />
              </ContextCard>
            </ContextPanel>
          }
        >
          <FormSection title="Origin & dates" columns={2}>
            {editing ? (
              <FormField label="Delivery" htmlFor="lot-delivery" error={errors.deliveryId}>
                <input id="lot-delivery" value={lot.deliveryNumber} readOnly />
                <input type="hidden" name="deliveryId" value={lot.deliveryId} />
                <p className="muted form-field__hint">
                  The delivery of a saved lot does not change.
                </p>
              </FormField>
            ) : (
              <FormField label="Delivery" htmlFor="lot-delivery" error={errors.deliveryId}>
                <select
                  id="lot-delivery"
                  name="deliveryId"
                  value={deliveryId}
                  onChange={(e) => setDeliveryId(e.target.value)}
                >
                  <option value="">Choose…</option>
                  {deliveries.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.number} · Call-off {d.callOffNumber}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField
              label="Storage location"
              htmlFor="lot-storage"
              error={errors.storageLocationId}
            >
              <select
                id="lot-storage"
                name="storageLocationId"
                defaultValue={lot?.storageLocationId ?? ''}
              >
                <option value="">Not set</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </FormField>
            <DateField
              label="Delivery date"
              name="deliveryDate"
              defaultValue={lot?.deliveryDate ?? today()}
              error={errors.deliveryDate}
            />
            <DateField
              label="Posting date"
              name="postingDate"
              defaultValue={lot?.postingDate ?? today()}
              error={errors.postingDate}
              readOnly={editing}
              hint={
                editing
                  ? 'The posting date of a saved lot does not change.'
                  : testMode
                    ? 'Defaults to today; test mode allows a future date.'
                    : 'Defaults to today; an earlier date is flagged as backdated.'
              }
            />
          </FormSection>

          <FormSection
            title="Weights"
            columns={3}
            note="NDW is calculated: NWW × (1 − H2O %). Use Override only when the weighbridge or umpire gives a different figure."
          >
            <UnitInput
              label="NWW (wet weight)"
              name="nww"
              value={nww}
              onChange={setNww}
              units={units}
              unitName="unit"
              unitValue={unit}
              onUnitChange={(u) => setUnit(u as Unit)}
              error={errors.nww}
              required
            />
            <UnitInput
              label="H2O"
              name="h2oPct"
              value={h2o}
              onChange={setH2o}
              unit="%"
              error={errors.h2oPct}
              required
            />
            <CalculatedField
              label="NDW (dry weight)"
              name="ndw"
              value={ndwText}
              unit={unit}
              overridden={overridden}
              overrideValue={override}
              onOverrideValueChange={setOverride}
              onOverride={() => {
                // Start from what is calculated now, in the unit of the form.
                setOverride(live.ndwKg ? trimmed(unitFromKg(live.ndwKg, unit)) : '');
                setOverridden(true);
              }}
              onRevert={() => setOverridden(false)}
              error={errors.ndw}
            />
          </FormSection>

          <FormSection
            title="Metal content (% of NDW)"
            columns={1}
            aside={<>Source: {sourceText(lot, quality ?? null)}</>}
          >
            <div className="form-field--wide">
              <datalist id="lot-element-symbols">
                {periodicTable.map((e) => (
                  <option key={e.symbol} value={e.symbol}>
                    {e.name}
                  </option>
                ))}
              </datalist>
              <table className="element-rows">
                <thead>
                  <tr>
                    <th scope="col">Element</th>
                    <th scope="col" className="is-numeric">
                      % of NDW
                    </th>
                    <th scope="col" className="is-numeric">
                      Contained kg
                    </th>
                    <th scope="col">
                      <span className="visually-hidden">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, n) => {
                    const kg = containedKg(live.ndwKg, r.percentage);
                    return (
                      <tr key={r.key}>
                        <td>
                          <input
                            name={`element.${n}.element`}
                            aria-label={`Element, row ${n + 1}`}
                            list="lot-element-symbols"
                            placeholder="Ni"
                            autoComplete="off"
                            value={r.element}
                            onChange={(e) => setRow(r.key, { element: e.target.value })}
                          />
                        </td>
                        <td className="is-numeric">
                          <input
                            name={`element.${n}.percentage`}
                            aria-label={`% of NDW, row ${n + 1}`}
                            inputMode="decimal"
                            placeholder="0.00"
                            autoComplete="off"
                            value={r.percentage}
                            onChange={(e) => setRow(r.key, { percentage: e.target.value })}
                          />
                        </td>
                        <td className="is-numeric">
                          <strong>{kg ? formatNumber(trimmed(kg)) : '—'}</strong>
                        </td>
                        <td className="is-numeric">
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Remove element, row ${n + 1}`}
                            onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 16 16"
                              aria-hidden="true"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                            >
                              <path d="M4 4l8 8M12 4l-8 8" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {elementErrors.map((message) => (
                <p key={message} className="field__error">
                  {message}
                </p>
              ))}
              <button
                type="button"
                className="button button--small"
                onClick={() => {
                  setRows((all) => [...all, { key: nextKey, element: '', percentage: '' }]);
                  setNextKey((k) => k + 1);
                }}
              >
                + Add element
              </button>
            </div>
          </FormSection>
        </RecordLayout>
      </Form>
    </>
  );
}

const sumKg = (a: Amount, b: Amount): Amount => add(a, b);
const negate = (a: Amount): Amount => mul(a, amount('-1'));
const unitFromKg = (kg: Amount, to: Unit): Amount => convert(kg, 'kg', to);
