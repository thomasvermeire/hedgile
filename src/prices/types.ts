import type { SourceType } from '../markets/markets';
import type { Unit } from '../units/units';

export interface PriceRow {
  id: string;
  date: string;
  /** In the reference's unit, rounded for display. */
  value: string;
  /** Exact stored USD per kg. */
  valueKg: string;
  sourceType: SourceType;
  postingDate: string;
  systemDate: string;
}

/** Where the latest update came from, top right of the page. */
export interface PriceSource {
  type: SourceType;
  fileName: string | null;
  /** The uploaded file in /attachments/:id; null for manual entries and the seed. */
  attachmentId: string | null;
  /** When the latest price was written (system date, ISO). */
  updatedAt: string;
}

/** The metal reference page: GET /api/market-data/metals/:id/prices. */
export interface PricePage {
  reference: { id: string; metal: string; name: string; source: string; unit: Unit };
  unitLabel: string;
  source: PriceSource | null;
  /** Newest first. */
  prices: PriceRow[];
  /** What the entry row proposes. */
  entry: {
    /** The next date the calendar publishes on after the latest price; null without a calendar. */
    nextDate: string | null;
    today: string;
    /** Future posting dates are allowed in test mode. */
    testMode: boolean;
  };
}
