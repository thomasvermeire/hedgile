import { z } from 'zod';

export interface StorageLocation {
  id: string;
  plantId: string;
  code: string;
  description: string;
}

export interface Plant {
  id: string;
  companyId: string;
  internalNumber: number;
  code: string;
  description: string;
  address: string | null;
  storageLocations: StorageLocation[];
}

/** One selectable storage location, as a goods receipt lists it. */
export interface StorageLocationOption {
  id: string;
  label: string;
  plantId: string;
  companyId: string;
}

const code = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, 'Enter a code')
  .max(20)
  .regex(/^[A-Z0-9-]+$/, 'Letters, digits and dashes only');

const optionalText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v ? v : undefined));

export const plantInput = z.object({
  companyId: z.string().trim().min(1, 'Choose a company'),
  code,
  description: z.string().trim().min(1, 'Enter a description').max(200),
  address: optionalText,
});
export type PlantInput = z.input<typeof plantInput>;

/** Editing a plant never moves it to another company. */
export const plantUpdateInput = plantInput.omit({ companyId: true });
export type PlantUpdateInput = z.input<typeof plantUpdateInput>;

export const storageLocationInput = z.object({
  code,
  description: z.string().trim().min(1, 'Enter a description').max(200),
});
export type StorageLocationInput = z.infer<typeof storageLocationInput>;
