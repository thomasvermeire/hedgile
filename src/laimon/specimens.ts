/**
 * The five hackathon specimen documents and the reference figures extraction must reproduce.
 * `fixtures` are what Claude returns for each specimen (the model is faked in tests); a wrong
 * reference figure here or a wrong figure from the extractor fails `specimens.test.ts`, which CI runs.
 *
 * The contract fields come from the owner's workbook (sheet PO). The invoice and certificate figures
 * are the ones on the specimen PDFs, as the story's acceptance criteria state them; the workbook's
 * own totals differ slightly (provisional total 2,185,755.55, final total 3,084,961.81, NDW 946,830.88).
 * The per-lot impurities (Fe, Cu, Zn) are not in the workbook.
 */
import type { DraftFields, ExtractedField } from './kinds.js';

export interface Specimen {
  id: string;
  kindId: string;
  /** Field -> the figure or text the extraction must give (compared as numbers when both are numeric). */
  reference: Record<string, string>;
}

const lotLines = Array.from({ length: 20 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0');
  return `Lot ${n}: Ni 38.26%; Co 2.39%; Fe 0.40%; Cu 0.05%; Zn 0.10%`;
}).join('\n');

export const specimens: Specimen[] = [
  {
    id: 'Contract P118317',
    kindId: 'purchase_contract',
    reference: {
      contractNumber: 'P118317',
      vendor: 'Glencore International AG',
      // From the workbook, sheet PO, the "Contract Creation" line of P118317.
      contractDate: '2018-11-18',
      material: 'Intermediate Product of Nickel Metallurgy',
      quantity: '1,643,518.52 kg',
      currency: 'USD',
      pricingPeriod: '2018-12-03 to 2018-12-14',
      deliveryPeriod: '2018-12-13',
    },
  },
  {
    id: 'GLN-PI-2018-0412',
    kindId: 'proforma_invoice',
    reference: {
      invoiceNumber: 'GLN-PI-2018-0412',
      currency: 'USD',
      totalAmount: '2,185,755.86',
      advancePercent: '90',
      amountDue: '1,967,180.27',
    },
  },
  {
    id: 'CoI MM/52651',
    kindId: 'certificate_of_inspection',
    reference: {
      certificateNumber: 'MM/52651',
      lotCount: '20',
      billsOfLading: '2',
      netWeightWet: '1,822,932',
      moisturePercent: '48.06',
      netWeightDry: '946,808.9',
    },
  },
  {
    id: 'CoA GLN-COA-2019-0052',
    kindId: 'certificate_of_analysis',
    reference: {
      certificateNumber: 'GLN-COA-2019-0052',
      nickelPercent: '38.26',
      cobaltPercent: '2.39',
    },
  },
  {
    id: 'GLN-FI-2019-0187',
    kindId: 'final_invoice',
    reference: {
      invoiceNumber: 'GLN-FI-2019-0187',
      pricePerTonne: '11,454.54545',
      pricePerPound: '15.11435',
      currency: 'USD',
      totalAmount: '3,084,961.91',
      amountDue: '1,117,781.64',
    },
  },
];

/** What the (faked) model returns for each specimen, as printed on the document. */
export const fixtures: Record<string, Record<string, string | null>> = {
  purchase_contract: {
    contractNumber: 'P118317',
    // The team's reading rules fill these (see reading-rules/demo.test.ts); a plain reading leaves them empty.
    ourReference: null,
    externalNumber: null,
    endDate: null,
    deliveryDate: null,
    // Sheet PO of the owner's workbook, contract P118317 (Contract Creation line, material M-0001
    // in sheet Materials). The workbook has no buyer, payment terms or incoterm: those stay empty.
    // The vendor address is not in the workbook (it is the vendor's address as printed on the contract).
    contractDate: '2018-11-18',
    vendor: 'Glencore International AG',
    vendorAddress: 'Baarermattstrasse 3, CH-6340 Baar',
    buyer: null,
    material: 'Intermediate Product of Nickel Metallurgy',
    quantity: '1,643,518.52 kg',
    priceBasis:
      'Nickel: LME Daily Cash Settlement, average; Cobalt: Metal Bulletin Low Grade Low (MBLL), average',
    pricingPeriod: '2018-12-03 to 2018-12-14',
    currency: 'USD',
    paymentTerms: null,
    incoterm: null,
    deliveryPeriod: '2018-12-13',
  },
  proforma_invoice: {
    invoiceNumber: 'GLN-PI-2018-0412',
    invoiceDate: null,
    seller: 'Glencore International AG',
    sellerReference: '54917731',
    contractNumber: 'P118317',
    currency: 'USD',
    totalAmount: '2,185,755.86',
    advancePercent: '90',
    amountDue: '1,967,180.27',
  },
  certificate_of_inspection: {
    certificateNumber: 'MM/52651',
    client: 'Hedgile Limited',
    clientReference: 'P118317',
    inspectionNumber: 'MM/52651',
    lotCount: '20',
    billsOfLading: '2',
    netWeightWet: '1,822,932',
    moisturePercent: '48.06',
    netWeightDry: '946,808.9',
  },
  certificate_of_analysis: {
    certificateNumber: 'GLN-COA-2019-0052',
    client: 'Hedgile Limited',
    clientReference: 'P118317',
    inspectionNumber: 'MM/52651',
    nickelPercent: '38.26',
    cobaltPercent: '2.39',
    lots: lotLines,
  },
  final_invoice: {
    invoiceNumber: 'GLN-FI-2019-0187',
    seller: 'Glencore International AG',
    contractNumber: 'P118317',
    provisionalInvoiceNumber: 'GLN-PI-2018-0412',
    pricePerTonne: '11,454.54545',
    pricePerPound: '15.11435',
    currency: 'USD',
    totalAmount: '3,084,961.91',
    amountDue: '1,117,781.64',
  },
};

export function fixtureResponse(kindId: string): Record<string, ExtractedField> {
  return Object.fromEntries(
    Object.entries(fixtures[kindId] ?? {}).map(([name, value]) => [
      name,
      { value, confidence: value === null ? 0 : 0.95, evidence: value },
    ])
  );
}

function asNumber(text: string): number | null {
  const cleaned = text.replace(/,/g, '').replace(/%/g, '').trim();
  return /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
}

/** The fields whose extracted value differs from the reference; empty means the specimen passes. */
export function compareToReference(
  fields: DraftFields,
  reference: Record<string, string>
): string[] {
  const wrong: string[] = [];
  for (const [name, expected] of Object.entries(reference)) {
    const got = fields[name]?.value ?? null;
    const a = got === null ? null : asNumber(got);
    const b = asNumber(expected);
    const same = a !== null && b !== null ? a === b : got === expected;
    if (!same) wrong.push(`${name}: expected ${expected}, got ${got ?? 'nothing'}`);
  }
  return wrong;
}
