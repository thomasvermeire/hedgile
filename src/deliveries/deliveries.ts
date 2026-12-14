/** Call-offs, deliveries and lots as the browser needs them too (data access: deliveries.server.ts). */
import { z } from 'zod';
import { isIsoDate } from '../posting/dates.js';
import { decimalString } from '../units/decimal.js';
import { unitSchema, type Unit } from '../units/units.js';
import {
  quantityBasisElementField,
  quantityBasisField,
  type Direction,
  type QuantityBasis,
} from '../contracts/contracts.js';
import { checkDeclared, declaredFields, type DeclaredFigures } from './declared.js';
import type { RejectionDecision } from '../contracts/rejection.js';
import { shipmentReferenceFields, type ShipmentReferences } from './references.js';

const positive = decimalString.refine((v) => Number(v) > 0, { message: 'Enter a number above 0' });
const isoDate = z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)');
const optionalId = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const callOffInput = z
  .object({
    contractId: z.string().trim().min(1, 'Choose a contract'),
    itemId: z.string().trim().min(1, 'Choose a contract item'),
    quantity: positive,
    unit: unitSchema,
    callOffDate: isoDate,
    /** Left out: the item's basis. Another basis is checked by `conversionProblem` on the server. */
    quantityBasis: quantityBasisField,
    quantityBasisElement: quantityBasisElementField,
  })
  .superRefine((c, ctx) => {
    if (c.quantityBasis === 'contained_metal' && !c.quantityBasisElement) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantityBasisElement'],
        message: 'Enter the element of the contained metal',
      });
    }
    if (c.quantityBasis !== 'contained_metal' && c.quantityBasisElement) {
      ctx.addIssue({
        code: 'custom',
        path: ['quantityBasisElement'],
        message: 'An element belongs to the basis Contained metal only',
      });
    }
  });
export type CallOffInput = z.input<typeof callOffInput>;

/**
 * A delivery, optionally with what it is declared with (see declared.ts) and its shipment references
 * (B/L, vessel, shipment number, see references.ts); unknown stays null.
 */
export const deliveryInput = z
  .object({
    callOffId: z.string().trim().min(1, 'Choose a call-off'),
    deliveryDate: isoDate,
    containerType: z
      .union([z.string().trim().max(40), z.null()])
      .optional()
      .transform((v) => (v ? v : null)),
    ...declaredFields,
    ...shipmentReferenceFields,
  })
  .superRefine(checkDeclared);
export type DeliveryInput = z.input<typeof deliveryInput>;

export const lotElementInput = z.object({
  element: z.string().trim().min(1).max(10),
  percentage: decimalString.refine((v) => Number(v) >= 0 && Number(v) <= 100, {
    message: 'Enter a percentage between 0 and 100',
  }),
});

/**
 * A lot as entered: wet weight (NWW) in `unit`, moisture (H2O %), optionally the dry weight (NDW);
 * left out, NDW = NWW x (1 - H2O % / 100). Metal content is a percentage of NDW per element.
 */
export const lotInput = z
  .object({
    deliveryId: z.string().trim().min(1, 'Choose a delivery'),
    nww: positive,
    unit: unitSchema.optional().default('kg'),
    h2oPct: decimalString.refine((v) => Number(v) >= 0 && Number(v) < 100, {
      message: 'Enter a percentage from 0 up to 100',
    }),
    ndw: positive.nullish(),
    storageLocationId: optionalId,
    deliveryDate: isoDate,
    elements: z.array(lotElementInput).max(40).default([]),
  })
  .superRefine((lot, ctx) => {
    const symbols = lot.elements.map((e) => e.element);
    if (new Set(symbols).size !== symbols.length) {
      ctx.addIssue({ code: 'custom', path: ['elements'], message: 'Each element once per lot' });
    }
    const total = lot.elements.reduce((sum, e) => sum + Number(e.percentage), 0);
    if (total > 100) {
      ctx.addIssue({
        code: 'custom',
        path: ['elements'],
        message: 'The elements add up to more than 100% of the dry weight',
      });
    }
  });
export type LotInput = z.input<typeof lotInput>;
export type ParsedLotInput = z.output<typeof lotInput>;

export interface CallOff {
  id: string;
  contractId: string;
  contractNumber: string;
  direction: Direction;
  itemId: string;
  number: string;
  quantity: string;
  unit: Unit;
  /** What the quantity is stated in; null when not stated (item without a basis). */
  quantityBasis: QuantityBasis | null;
  quantityBasisElement: string | null;
  callOffDate: string;
  /** Made and kept in step by Hedgile for an item of a spot contract (auto-call-off.server.ts). The server always fills these four fields; optional so older fixtures stay valid. */
  automatic?: boolean;
  /** The item's tolerance, read from the item (a call-off keeps no copy): +/- percent and who may use it. */
  tolerancePct?: string | null;
  toleranceOption?: 'buyer' | 'seller' | null;
  /** An automatic call-off that no longer matches its item (it has deliveries, so it was not changed). */
  changeFlagged?: boolean;
  systemDate: string;
  postingDate: string;
}

export interface Delivery {
  id: string;
  contractId: string;
  contractNumber: string;
  direction: Direction;
  callOffId: string;
  callOffNumber: string;
  number: string;
  deliveryDate: string;
  containerType: string | null;
  systemDate: string;
  postingDate: string;
  /** Declared wet weight, moisture and provisional assays with what follows from them (null = unknown). */
  declared: DeclaredFigures;
  /** B/L number and date, vessel or conveyance, shipment number, place of loading (null = not known). */
  references: ShipmentReferences;
}

export interface LotElement {
  element: string;
  percentage: string;
  kg: string;
}

export interface Lot {
  id: string;
  contractId: string;
  contractNumber: string;
  direction: Direction;
  deliveryId: string;
  deliveryNumber: string;
  number: string;
  /** Weights in kg. */
  nwwKg: string;
  h2oPct: string;
  ndwKg: string;
  /** NDW was entered by hand instead of calculated from NWW and H2O %. */
  ndwOverridden: boolean;
  storageLocationId: string | null;
  deliveryDate: string;
  systemDate: string;
  postingDate: string;
  elements: LotElement[];
  /** Where the lot stands on assay: a final analysis (FA), a provisional one (PA), or none yet. */
  assayStatus: AssayStatus;
  /** The buyer's decision on an assay above a rejection limit (reject / accept); null when none. */
  rejection: RejectionDecision | null;
}

export type AssayStatus = 'final' | 'provisional' | 'awaiting';

/** Weights and metal content summed over the lots of a delivery or a contract (kg). */
export interface Totals {
  deliveries: number;
  lots: number;
  nwwKg: string;
  ndwKg: string;
  elements: { element: string; kg: string }[];
}
