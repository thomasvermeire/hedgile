import { z } from 'zod';

/** Quality stage values the browser needs too (the data access is in stages.server.ts). */
export type StageStatus = 'active' | 'inactive' | 'locked';

export interface QualityStage {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: StageStatus;
  sortOrder: number;
}

const description = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v ? v : null));

const sortOrder = z
  .preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string().trim().optional())
  .transform((v) => (v ? Number(v) : undefined))
  .refine((v) => v === undefined || (Number.isInteger(v) && v >= 0 && v <= 9999), {
    message: 'Enter a whole number from 0 to 9999',
  });

export const stageInput = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100),
  description,
  sortOrder,
});
export type StageInput = z.infer<typeof stageInput>;

export const newStageInput = stageInput.extend({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use two letters, e.g. TA'),
});
export type NewStageInput = z.infer<typeof newStageInput>;
