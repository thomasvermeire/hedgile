/**
 * Figures derived from the owner's hackathon workbook (Hedgile_Hackaton_20261121.xlsx), sheet PO,
 * purchase order P118317 (Glencore, material M-0001), row "Provisional Invoice" of 2018-12-20, lot 1-20.
 * Only the figures the tests need; the workbook itself is not in the repository.
 */
export const P118317 = {
  /** Quantity (kg product) = NWW in kg. */
  nwwKg: '1826872',
  /** Water % (on NWW). */
  waterPct: '48',
  /** NDW (the sheet shows 949.97344 WMT). */
  ndwKg: '949973.44',
  /** Metal % 1 / 2 (on NDW): Ni and Co. */
  niPct: '38.7',
  coPct: '2.5',
  /** Quantity Metal 1 / 2 (kg metal). */
  niKg: '367639.72128', // the sheet rounds to 367639.72
  coKg: '23749.336',
  /** Payable Ni % and Co %. */
  payableNiPct: '70',
  payableCoPct: '46',
  /** Shipping & Handling and Treatment charge per WMT, and their amounts on 1826.872 WMT. */
  shPerWmt: '80',
  tcPerWmt: '35',
  shAmount: '146149.76',
  tcAmount: '63940.52',
} as const;
