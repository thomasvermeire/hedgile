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

/** Shipping and handling -80 and treatment -35 USD per WMT (deducted, so negative). */
const glencoreCharges = [
  'Shipping and handling | -80 | WMT | USD',
  'Treatment | -35 | WMT | USD',
].join('\n');

/**
 * Four pricing lines, Ni and Co, provisional and final. The payable percentages (Ni 70, Co 46) and the
 * final QP rules (first 10 / first 4 business days of M+1) are the ones the contract fixtures hold
 * (`createSpecimen`); the repo has no provisional terms, so the provisional lines use the same rules
 * on the delivery month itself (M), which is how the three-way match prices a provisional invoice.
 */
const glencorePricing = [
  'LME Nickel Cash Settlement | provisional | 70 | first_n_business_days | 10 | 0 |',
  'LME Nickel Cash Settlement | final | 70 | first_n_business_days | 10 | 1 |',
  'Metal Bulletin Low Grade Low (MBLL) | provisional | 46 | first_n_business_days | 4 | 0 |',
  'Metal Bulletin Low Grade Low (MBLL) | final | 46 | first_n_business_days | 4 | 1 |',
].join('\n');

/** The weights block of GLN-PI-2018-0412 (modelled on the story's description): figures as printed, no thousands separators. */
const weightFixture = {
  weightLines: ['HH containers | WMT | 0.00000', 'QNVU/RNOU containers | WMT | 1826.87200'].join(
    '\n'
  ),
  totalWmt: '1826.87200',
  moisturePct: '48.00',
  dmt: '949.97344',
  containedMetals: ['Ni | 38.70 | 367.63972 | MT', 'Co | 2.50 | 52358.32336 | lb'].join('\n'),
};
const weightReference: Record<string, string> = weightFixture;

export const specimens: Specimen[] = [
  {
    id: 'Contract P118317',
    kindId: 'purchase_contract',
    reference: {
      contractNumber: 'P118317',
      ourReference: 'P118317',
      theirReference: '54917731',
      vendor: 'Glencore International AG',
      // From the workbook, sheet PO, the "Contract Creation" line of P118317.
      contractDate: '2018-11-18',
      material: 'Intermediate Product of Nickel Metallurgy',
      currency: 'USD',
      pricingPeriod: '2018-12-03 to 2018-12-14',
      // The contract terms the owner gave for the Glencore specimen (story "purchase contract draft").
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      deliveryDate: '2018-12-15',
      quantity: '355 mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '20',
      provisionalPct: '90',
      charges: glencoreCharges,
      pricingLines: glencorePricing,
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
    // Modelled on the story's description: no real PDF of this document is in the repository.
    id: 'GLN-PI-2018-0412 (PROVISIONAL INVOICE)',
    kindId: 'provisional_invoice',
    reference: {
      invoiceNumber: 'GLN-PI-2018-0412',
      invoiceDate: '2018-12-20',
      dueDate: '2018-12-25',
      pricingMonth: '2018-12',
      seller: 'Glencore International AG',
      countryOfOrigin: 'New Caledonia',
      incoterm: 'FOB Port of Prony Bay, New Caledonia',
      contractNumber: 'P118317',
      contractNumberLabel: 'SALES CONTRACT NO',
      currency: 'USD',
      paymentReference: 'GLN-PI-2018-0412 / P118317',
      ...weightReference,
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
    // P118317 is OUR number (the buyer's YOUR REFERENCE NO), 54917731 the seller's SALES CONTRACT NO.
    ourReference: 'P118317',
    theirReference: '54917731',
    // Sheet PO of the owner's workbook, contract P118317 (Contract Creation line, material M-0001
    // in sheet Materials). The workbook has no buyer, payment terms or incoterm: those stay empty.
    // The vendor address is not in the workbook (it is the vendor's address as printed on the contract).
    contractDate: '2018-11-18',
    vendor: 'Glencore International AG',
    vendorAddress: 'Baarermattstrasse 3, CH-6340 Baar',
    buyer: null,
    material: 'Intermediate Product of Nickel Metallurgy',
    quantity: '355 mt',
    priceBasis:
      'Nickel: LME Daily Cash Settlement, average; Cobalt: Metal Bulletin Low Grade Low (MBLL), average',
    pricingPeriod: '2018-12-03 to 2018-12-14',
    currency: 'USD',
    paymentTerms: null,
    incoterm: null,
    deliveryPeriod: 'December 2018',
    startDate: '2018-11-18',
    endDate: '2019-04-30',
    deliveryDate: '2018-12-15',
    expectedDeliveryMonth: '2018-12',
    expectedShipmentMonth: null,
    quantityBasis: 'contained_metal',
    quantityBasisElement: 'Ni',
    tolerancePct: '20',
    toleranceOption: null,
    provisionalPct: '90',
    paymentDaysProvisional: null,
    paymentDaysFinal: null,
    charges: glencoreCharges,
    pricingLines: glencorePricing,
    // The contract's quality is its typical analysis only: no limits (owner's decision of 08/12).
    contractualAnalysis: null,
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
  provisional_invoice: {
    invoiceNumber: 'GLN-PI-2018-0412',
    invoiceDate: '2018-12-20',
    dueDate: '2018-12-25',
    pricingMonth: '2018-12',
    seller: 'Glencore International AG',
    billTo: 'Hedgile Limited',
    attention: null,
    material: 'Intermediate Product of Nickel Metallurgy',
    countryOfOrigin: 'New Caledonia',
    incoterm: 'FOB Port of Prony Bay, New Caledonia',
    contractNumber: 'P118317',
    contractNumberLabel: 'SALES CONTRACT NO',
    currency: 'USD',
    paymentReference: 'GLN-PI-2018-0412 / P118317',
    ...weightFixture,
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
    // the weights block is not part of the specimen figures: the document prints none here
    weightLines: null,
    totalWmt: null,
    moisturePct: null,
    dmt: null,
    containedMetals: null,
  },
};

/** What the document prints around the weight figures (the evidence quote of each field). */
const evidenceFor: Record<string, string> = {
  weightLines: 'HH containers 0.00000 WMT; QNVU/RNOU containers 1,826.87200 WMT',
  totalWmt: 'Total 1,826.87200 WMT',
  moisturePct: 'Moisture 48.00%',
  dmt: 'Dry weight 949.97344 DMT',
  containedMetals: 'Ni 38.70% 367.63972 MT; Co 2.50% 52,358.32336 lb',
};

export function fixtureResponse(kindId: string): Record<string, ExtractedField> {
  return Object.fromEntries(
    Object.entries(fixtures[kindId] ?? {}).map(([name, value]) => [
      name,
      {
        value,
        confidence: value === null ? 0 : 0.95,
        evidence: value === null ? null : (evidenceFor[name] ?? value),
      },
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
