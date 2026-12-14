/** Lots, deliveries and call-offs for the component tests of the Lots screens. */
import type { CallOff, Delivery, Lot } from './deliveries';
import type { ContractWithItems } from './route';
import type { StorageLocationOption } from '../master-data/plants';
import { NO_DECLARED_FIGURES } from './declared';
import { NO_SHIPMENT_REFERENCES } from './references';

export const locations: StorageLocationOption[] = [
  { id: 'sloc_1', label: 'ANT / WH2 · Antwerp WH2', plantId: 'p1', companyId: 'c1' },
  { id: 'sloc_2', label: 'RTM / T3 · Rotterdam T3', plantId: 'p2', companyId: 'c1' },
];

export function delivery(overrides: Partial<Delivery> = {}): Delivery {
  return {
    id: 'dlv_1',
    contractId: 'con_1',
    contractNumber: 'PC000001',
    direction: 'purchase',
    callOffId: 'co_1',
    callOffNumber: 'PC000001/01',
    number: 'PC000001/01/1',
    deliveryDate: '2026-12-08',
    containerType: null,
    systemDate: '2026-12-08T09:00:00Z',
    postingDate: '2026-12-08',
    declared: NO_DECLARED_FIGURES,
    references: NO_SHIPMENT_REFERENCES,
    ...overrides,
  };
}

export const deliveries: Delivery[] = [
  delivery(),
  delivery({
    id: 'dlv_2',
    callOffNumber: 'PC000001/02',
    number: 'PC000001/02/1',
    callOffId: 'co_2',
  }),
];

export const callOffs: CallOff[] = [
  {
    id: 'co_1',
    contractId: 'con_1',
    contractNumber: 'PC000001',
    direction: 'purchase',
    itemId: 'item_1',
    number: 'PC000001/01',
    quantity: '100',
    unit: 'mt',
    quantityBasis: null,
    quantityBasisElement: null,
    callOffDate: '2026-11-01',
    systemDate: '2026-11-01T09:00:00Z',
    postingDate: '2026-11-01',
  },
];

export const contracts: ContractWithItems[] = [
  {
    id: 'con_1',
    direction: 'purchase',
    number: 'PC000001',
    partnerId: 'bp_1',
    partnerName: 'Acme Metals AG',
    partnerNumber: 'V000001',
    startDate: '2026-11-01',
    endDate: '2027-11-01',
    currency: 'USD',
    status: 'open',
    systemDate: '2026-11-01T09:00:00Z',
    postingDate: '2026-11-01',
    externalNumber: null,
    counterpartyReference: null,
    ourReference: null,
    items: [
      {
        id: 'item_1',
        contractId: 'con_1',
        lineNo: 1,
        materialId: 'mat_1',
        materialCode: 'NiCo-H',
        materialName: 'Ni-Co hydroxide',
        quantity: '100',
        unit: 'mt',
        tolerancePct: '5',
        toleranceOption: null,
        quantityBasis: null,
        quantityBasisElement: null,
        qualitySpec: null,
        quality: [],
        pricing: [],
      },
    ],
  },
];

export function lot(overrides: Partial<Lot> = {}): Lot {
  return {
    id: 'lot_1',
    contractId: 'con_1',
    contractNumber: 'PC000001',
    direction: 'purchase',
    deliveryId: 'dlv_1',
    deliveryNumber: 'PC000001/01/1',
    number: 'PC000001/01/1/01',
    rejection: null,
    nwwKg: '25420',
    h2oPct: '8.2',
    ndwKg: '23335.56',
    ndwOverridden: false,
    storageLocationId: 'sloc_1',
    deliveryDate: '2026-12-08',
    systemDate: '2026-12-08T09:00:00Z',
    postingDate: '2026-12-08',
    elements: [
      { element: 'Ni', percentage: '1.85', kg: '431.7' },
      { element: 'Co', percentage: '0.12', kg: '28' },
    ],
    assayStatus: 'provisional',
    ...overrides,
  };
}

export const lots: Lot[] = [
  lot(),
  lot({
    id: 'lot_2',
    number: 'PC000001/01/1/02',
    nwwKg: '24980',
    h2oPct: '8.45',
    ndwKg: '22869.31',
    deliveryDate: '2026-12-03',
    storageLocationId: 'sloc_2',
    assayStatus: 'final',
  }),
  lot({
    id: 'lot_3',
    deliveryId: 'dlv_2',
    deliveryNumber: 'PC000001/02/1',
    number: 'PC000001/02/1/01',
    nwwKg: '25050',
    h2oPct: '8.8',
    ndwKg: '22845.6',
    ndwOverridden: true,
    deliveryDate: '2026-11-27',
    elements: [],
    assayStatus: 'awaiting',
  }),
];
