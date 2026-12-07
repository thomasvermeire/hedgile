import type { StockValuationMethod } from '../master-data/companies.js';

/** One legal entity and its stock valuation method (browser-safe shape). */
export interface CompanyValuation {
  id: string;
  name: string;
  method: StockValuationMethod | null;
}
