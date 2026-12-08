import { z } from 'zod';
import { isCurrencyCode } from '../currencies/currencies.js';

/** Company values the browser needs too (the data access is in companies.server.ts). */
export const stockValuationMethodOptions = ['WAVG', 'Batch', 'FIFO', 'LIFO'] as const;
export type StockValuationMethod = (typeof stockValuationMethodOptions)[number];

/** What each stock valuation method means, shown next to it on the company card. */
export const stockValuationMeanings: Record<StockValuationMethod, string> = {
  WAVG: 'Weighted average cost',
  Batch: 'Cost per batch',
  FIFO: 'First in, first out',
  LIFO: 'Last in, first out',
};

export interface Company {
  id: string;
  name: string;
  legalName: string | null;
  commercialName: string | null;
  country: string | null;
  vatNumber: string | null;
  registrationNumber: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
  stateProvince: string | null;
  website: string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  stockValuationMethod: StockValuationMethod | null;
  /** Locked here; changed only in Settings > Currencies. */
  baseCurrency: string;
  reportingCurrency: string | null;
  address: string | null;
}

const optionalText = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((v) => (v ? v : null));

const optionalShortText = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((v) => (v ? v : null));

export const companyInput = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(200),
  legalName: optionalText,
  commercialName: optionalText,
  country: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[A-Z]{2}$/.test(v), 'Use a two-letter country code, e.g. NL'),
  vatNumber: optionalText,
  registrationNumber: optionalText,
  addressLine1: optionalText,
  addressLine2: optionalText,
  city: optionalText,
  postalCode: optionalShortText,
  stateProvince: optionalText,
  website: optionalText,
  contactPerson: optionalText,
  contactEmail: optionalText.refine(
    (v) => v === null || z.email().safeParse(v).success,
    'Enter a valid email address'
  ),
  contactPhone: optionalShortText,
  stockValuationMethod: z
    .enum(stockValuationMethodOptions)
    .optional()
    .transform((v) => (v ? v : null)),
  reportingCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || isCurrencyCode(v), 'Choose a currency from the list'),
  address: optionalText,
});
export type CompanyInput = z.infer<typeof companyInput>;
