import type { Period } from './periods.js';

/** A book metal as the Books page shows it; safe for browser code. */
export interface BookMetal {
  id: string;
  metalId: string;
  symbol: string;
  name: string;
  baseUom: string;
  baseCurrency: string;
  periods: Period[];
  /** Active on the day the list was read. */
  activeToday: boolean;
}
