import type { Essentials } from './essentials';

/**
 * Sales contract S118360 for Traxys Far East Limited (C000001): the "Contract Creation" line of the
 * SO sheet of Hedgile_Hackaton_20261121.xlsx (document date 2018-11-18). The quantity tolerance is
 * not in the workbook: 5 is a test value.
 */
export const S118360_ESSENTIALS: Essentials = {
  contractNumber: 'S118360',
  customerName: 'Traxys Far East Limited',
  material: 'M-0001 Intermediate Product of Nickel Metallurgy',
  quantityKg: '657407.4074',
  tolerancePct: '5',
  payables: [
    { metal: 'Nickel', pct: '72' },
    { metal: 'Cobalt', pct: '50' },
  ],
  qpRules: [
    {
      metal: 'Nickel',
      market: 'LME',
      reference: 'Daily Cash Settlement',
      type: 'AVG',
      formula:
        'M+1, counted from the Holding & Title Certificate Date (provisional: 2018-12-03 to 2018-12-14)',
    },
    {
      metal: 'Cobalt',
      market: 'Metal Bulletin',
      reference: 'Low Grade Low (MBLL)',
      type: 'AVG',
      formula: 'month 2019-04 (provisional: 2018-12-03 to 2018-12-14)',
    },
  ],
  shippingHandlingPerWmt: '80',
  treatmentPerWmt: '35',
  deliveryDate: '2018-12-13',
  currency: 'USD',
};

export const S118360_POSTING_DATE = '2018-11-18';
