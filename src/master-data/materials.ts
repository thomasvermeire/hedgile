import { z } from 'zod';
import { findElement } from '../books/elements.js';
import { uomValues } from '../books/lists.js';
import { decimalString } from '../units/decimal.js';
import { METALS } from './metals.js';

/** The basis a typical analysis percentage refers to: wet weight (NWW) or dry weight (NDW). */
export const analysisBases = ['NWW', 'NDW'] as const;
export type AnalysisBasis = (typeof analysisBases)[number];

/** The quality stage under which a material's typical analysis is shown and used by default. */
export const TYPICAL_ANALYSIS_STAGE = 'TA';

export interface Material {
  id: string;
  code: string;
  name: string;
  metal: string;
}

export interface AnalysisLine {
  element: string;
  /** Exact decimal, e.g. "46" or "0.5". */
  percentage: string;
  basis: AnalysisBasis;
}

export interface MaterialDetail extends Material {
  internalNumber: string | null;
  productFamily: string | null;
  subgroup: string | null;
  payableMetals: string[];
  typicalAnalysis: AnalysisLine[];
  stockUom: string;
  minStock: string | null;
  leadTimeDays: number | null;
  minReorder: string | null;
  /** Locked: always false until dangerous goods handling is built. */
  dangerousGoods: boolean;
}

const optionalText = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((v) => (v ? v : null));

const optionalQuantity = z
  .union([decimalString, z.literal('')])
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || !v.startsWith('-'), 'Enter zero or more');

const analysisLine = z.object({
  element: z
    .string()
    .trim()
    .min(1, 'Enter an element, e.g. Ni')
    .max(10)
    .regex(/^[A-Za-z][A-Za-z0-9]*$/, 'Letters and digits only, e.g. Ni or H2O'),
  percentage: decimalString.refine((v) => {
    const n = Number(v);
    return n >= 0 && n <= 100;
  }, 'A percentage is between 0 and 100'),
  basis: z.enum(analysisBases, { error: 'Choose NWW or NDW' }),
});

export const materialInput = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(1, 'Enter a code')
      .max(40)
      .regex(/^[A-Z0-9-]+$/, 'Letters, digits and dashes only'),
    name: z.string().trim().min(1, 'Enter a name').max(200),
    metal: z.enum(METALS, { error: 'Choose a metal from the list' }),
    internalNumber: optionalText,
    productFamily: optionalText,
    subgroup: optionalText,
    payableMetals: z
      .array(
        z
          .string()
          .trim()
          .refine((s) => findElement(s) !== undefined, 'Use element symbols such as Ni or Co')
      )
      .max(30)
      .default([]),
    typicalAnalysis: z.array(analysisLine).max(60).default([]),
    stockUom: z
      .string()
      .refine((v) => uomValues.includes(v), 'Choose a unit')
      .default('kg'),
    minStock: optionalQuantity,
    leadTimeDays: z
      .union([z.number(), z.string()])
      .optional()
      .transform((v) => (v === undefined || v === '' ? null : Number(v)))
      .refine(
        (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 3650),
        'Enter a whole number of days'
      ),
    minReorder: optionalQuantity,
  })
  .superRefine((input, ctx) => {
    const dup = (items: string[], path: string, message: string) => {
      if (new Set(items).size !== items.length)
        ctx.addIssue({ code: 'custom', path: [path], message });
    };
    dup(input.payableMetals, 'payableMetals', 'List each payable metal once');
    dup(
      input.typicalAnalysis.map((l) => l.element),
      'typicalAnalysis',
      'List each element once in the typical analysis'
    );
  });
export type MaterialInput = z.infer<typeof materialInput>;

/** A row of the Materials list: the material with its payable metals, typical analysis and creation time. */
export interface MaterialRow extends Material {
  createdAt: string;
  payableMetals: string[];
  typicalAnalysis: AnalysisLine[];
}
