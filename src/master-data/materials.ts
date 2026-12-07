import { z } from 'zod';
import { METALS } from './metals.js';

export interface Material {
  id: string;
  code: string;
  name: string;
  metal: string;
}

export const materialInput = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'Enter a code')
    .max(40)
    .regex(/^[A-Z0-9-]+$/, 'Letters, digits and dashes only'),
  name: z.string().trim().min(1, 'Enter a name').max(200),
  metal: z.enum(METALS, { error: 'Choose a metal from the list' }),
});
export type MaterialInput = z.infer<typeof materialInput>;
