import { z } from 'zod';
import { unitSchema, type Unit } from '../units/units';

/** Shared by the Markets page and its server module; safe for browser code. */
export const sourceTypes = ['manual', 'upload', 'connection'] as const;
export type SourceType = (typeof sourceTypes)[number];

export const sourceTypeLabels: Record<SourceType, string> = {
  manual: 'Manual',
  upload: 'Upload',
  connection: 'Connection',
};

export const sourceTypeOptions = sourceTypes.map((t) => ({
  value: t,
  label: sourceTypeLabels[t],
}));

export interface MetalReferenceView {
  id: string;
  metalId: string;
  name: string;
  /** The publisher, e.g. LME or MB. */
  source: string;
  sourceType: SourceType;
  /** The unit its prices are quoted and shown in (they are stored in USD per kg). */
  priceUnit: Unit;
  active: boolean;
}

export interface MetalView {
  id: string;
  symbol: string;
  name: string;
  /** True when the organisation keeps books for this metal; otherwise market-only. */
  isBook: boolean;
  references: MetalReferenceView[];
}

export const metalInput = z.object({
  symbol: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{1,3}$/, 'Use the element symbol, one to three letters, e.g. Zn')
    .transform((v) => v.charAt(0).toUpperCase() + v.slice(1).toLowerCase()),
  name: z.string().trim().min(1, 'Enter a name').max(100),
});
export type MetalInput = z.infer<typeof metalInput>;

export const metalRenameInput = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
});

export const referenceInput = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(200),
  source: z.string().trim().min(1, 'Enter the publisher, e.g. LME').max(100),
  sourceType: z.enum(sourceTypes, 'Choose Manual, Upload or Connection'),
  // Left out on an update it stays as it is; a new reference starts in kg.
  priceUnit: unitSchema.optional(),
  // A checkbox ('on') from a form, or a boolean from the JSON API.
  active: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === 'on' || v === '1' || v === 'true'),
});
export type ReferenceInput = z.infer<typeof referenceInput>;

export const priceUnitOptions = [
  { value: 'mt', label: 'USD/t' },
  { value: 'lb', label: 'USD/lb' },
  { value: 'kg', label: 'USD/kg' },
];
