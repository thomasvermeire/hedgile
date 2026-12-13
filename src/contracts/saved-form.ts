/**
 * The adapter between a saved contract and the shared contract layout (browser-safe, pure). The
 * layout's lines post under the names the contract form has always used (`contractBody` reads them),
 * so this only turns the stored contract into what each line starts with.
 */
import type { ConfirmOptions } from '../laimon/ConfirmDocumentFields';
import type { SavedParts } from '../laimon/ContractLayout';
import type { PricingLine as ScreenPricingLine } from '../laimon/ReviewPricingTab';
import type { ContractPickers } from './ContractForm';
import type { ContractDetail } from './contracts';

const text = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value);

/** What each shared form field starts with, from the stored contract. */
export function savedStarts(c: ContractDetail): Record<string, string> {
  const item = c.items[0];
  return {
    partnerId: c.partnerId,
    externalNumber: text(c.externalNumber),
    ourReference: text(c.ourReference),
    counterpartyReference: text(c.counterpartyReference),
    startDate: c.startDate,
    endDate: c.endDate,
    deliveryDate: text(c.deliveryDate),
    expectedDeliveryMonth: text(c.expectedDeliveryMonth),
    expectedShipmentMonth: text(c.expectedShipmentMonth),
    holdingTitleDate: text(c.holdingTitleDate),
    incoterm: text(c.incoterm),
    incotermPlace: text(c.incotermPlace),
    incotermVersion: text(c.incotermVersion),
    contractType: text(c.contractType),
    postingDate: c.postingDate,
    currency: c.currency,
    spotExchangeRate: c.spotExchangeRate || '1',
    provisionalPct: c.provisionalPct || '90',
    paymentDaysProvisional: text(c.paymentDaysProvisional),
    paymentDaysFinal: text(c.paymentDaysFinal),
    fixedCosts: text(c.fixedCosts),
    freightReimbursement: text(c.freightReimbursement),
    freightReimbursementCap: text(c.freightReimbursementCap),
    materialId: text(item?.materialId),
    quantity: text(item?.quantity),
    unit: item?.unit ?? 'mt',
    quantityBasis: text(item?.quantityBasis),
    quantityBasisElement: text(item?.quantityBasisElement),
    tolerancePct: item?.tolerancePct ?? '0',
    toleranceOption: text(item?.toleranceOption),
    originCountry: text(item?.originCountry),
    originText: text(item?.originText),
  };
}

/** The rows the saved-only parts of the tabs start with: charges, quality lines, container limits. */
export function savedParts(c: ContractDetail): SavedParts {
  const item = c.items[0];
  return {
    contractId: c.id,
    item: {
      qualitySpec: text(item?.qualitySpec),
      quality: (item?.quality ?? []).map((q) => ({
        element: q.element,
        basis: q.basis,
        percentage: q.percentage,
        minPct: text(q.minPct),
        maxPct: text(q.maxPct),
        contractualPct: text(q.contractualPct),
      })),
      containers: c.containerLimits.map((l) => ({
        containerType: l.containerType,
        maxWmt: l.maxWmt,
      })),
    },
    charges: c.charges.map((x) => ({
      code: x.code,
      direction: x.direction,
      amountPerWmt: x.amountPerWmt,
      unitBasis: x.unitBasis,
      element: text(x.element),
      currency: x.currency,
    })),
    penalties: (c.penalties ?? []).map((p) => ({
      lineNo: String(p.lineNo),
      itemLineNo: p.itemLineNo === null ? '' : String(p.itemLineNo),
      elements: p.elements,
      unit: p.unit,
      freeLimit: p.freeLimit,
      step: p.step,
      ratePerStep: p.ratePerStep,
      currency: p.currency,
      rateBasis: p.rateBasis,
      rejectionLimit: p.rejectionLimit ?? '',
      proRata: p.proRata ? 'true' : 'false',
      cap: p.cap ?? '',
    })),
    otherConditions: (c.otherConditions ?? []).map((o) => ({
      lineNo: String(o.lineNo),
      description: o.description,
      direction: o.direction,
      amount: o.amount,
      currency: o.currency,
    })),
  };
}

/** What a new contract (`contracts/new`) starts with: the contract form's defaults, nothing else. */
export function newStarts(postingDate: string): Record<string, string> {
  return {
    postingDate,
    currency: 'USD',
    spotExchangeRate: '1',
    provisionalPct: '90',
    unit: 'mt',
    tolerancePct: '0',
  };
}

/** A new contract has no charges, quality lines or container limits of its own yet. */
export function newParts(): SavedParts {
  return {
    contractId: null,
    item: { qualitySpec: '', quality: [], containers: [] },
    charges: [],
    otherConditions: [],
    penalties: [],
  };
}

/** The pickers as the shared tabs' selects take them. */
export function pickerOptions(pickers: ContractPickers): ConfirmOptions {
  return {
    vendors: pickers.partners,
    vendorMatch: null,
    materials: pickers.materials,
    references: pickers.references,
    stages: [],
  };
}

/** The pricing lines of the first item as the pricing cards keep them. */
export function savedPricingLines(c: ContractDetail): ScreenPricingLine[] {
  return (c.items[0]?.pricing ?? []).map((p) => ({
    referenceId: p.metalReferenceId,
    reference: p.referenceName,
    kind: p.kind,
    payablePct: p.payablePct,
    qpRule: p.qpRule,
    qpN: text(p.qpN),
    qpOffset: text(p.qpOffset),
    // An event month is worked out from the event's date, so it is shown, not typed.
    qpMonth: p.qpEvent ? '' : text(p.qpMonth),
    qpEvent: text(p.qpEvent),
  }));
}

/** What the shared tabs' selects are fed with: the pickers, plus references the contract still uses. */
export function savedOptions(pickers: ContractPickers, c: ContractDetail): ConfirmOptions {
  const known = new Set(pickers.references.map((r) => r.id));
  const missing = (c.items[0]?.pricing ?? [])
    .filter((p) => !known.has(p.metalReferenceId))
    .map((p) => ({ id: p.metalReferenceId, metal: p.metal, name: p.referenceName }));
  const references = [
    ...pickers.references,
    ...missing.filter((r, i) => missing.findIndex((o) => o.id === r.id) === i),
  ];
  return {
    vendors: pickers.partners,
    vendorMatch: null,
    materials: pickers.materials,
    references,
    stages: [],
  };
}
