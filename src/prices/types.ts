import type { SourceType } from '../markets/markets';
import type { MonthlyAverage } from './averages';
import type { Unit } from '../units/units';

/** Why a price is under review (flagged as an outlier) or how its review ended. */
export interface PriceReview {
  status: 'flagged' | 'accepted' | 'corrected';
  previousDate: string | null;
  /** The previous price, in the reference's unit. */
  previousValue: string | null;
  /** Signed percent against the previous price. */
  deviationPct: string | null;
  thresholdPct: string | null;
  explanation: string | null;
  explanationSource: 'rules' | 'laimon' | null;
}

/** An uploaded price that a user changed (the outlier review's correction). */
export interface PriceAdjustment {
  /** What the file had, in the reference's unit. */
  originalValue: string;
  /** Who changed it (name, else email) and when (ISO). */
  by: string;
  at: string;
}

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
  /** Null for a price that was never reviewed. */
  review: PriceReview | null;
  /** Who entered a manual price (name, else email); null for uploads and the seed. */
  enteredBy: string | null;
  /** Set when an uploaded price was changed by hand: shown as Adjusted. */
  adjustment: PriceAdjustment | null;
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
  /** Mean price per month, newest month first. */
  averages: MonthlyAverage[];
  /** What the entry row proposes. */
  entry: {
    /** The next date the calendar publishes on after the latest price; null without a calendar. */
    nextDate: string | null;
    today: string;
    /** Future posting dates are allowed in test mode. */
    testMode: boolean;
  };
}

/** What an upload left out, and why: shown to the user. */
export interface SkippedCell {
  /** The reference's name; empty when the whole row was refused (its date is not a date). */
  reference: string;
  /** The date as written in the file. */
  date: string;
  /** The line of the file (the header is line 1). */
  line: number;
  reason: string;
}

/** A price in the file that differs from the one the reference already has for that date. */
export interface PriceConflict {
  reference: string;
  /** The date as written in the file. */
  date: string;
  line: number;
  /** The price that stays, in the reference's unit, and how it got there. */
  existing: string;
  existingSource: SourceType;
  /** The price that stays was changed by hand after an upload: it stays marked Adjusted. */
  existingAdjusted: boolean;
  /** The price in the file, as written. */
  incoming: string;
}

export interface UploadReport {
  fileName: string;
  /** The stored copy of the file (linked from the page); null when nothing was added. */
  attachmentId: string | null;
  added: number;
  addedByReference: { referenceId: string; name: string; count: number }[];
  /** Prices in the file that equal the existing price for their date: left as they are. */
  kept: number;
  /** Prices that differ from the existing one: not applied, listed for the user. */
  conflicts: PriceConflict[];
  skipped: SkippedCell[];
  /** Prices of this upload flagged as outliers: out of valuation until accepted or corrected. */
  flagged: { priceId: string; reference: string; date: string; line: number }[];
  /** Columns of the file that match no reference of this upload, with the reason. */
  ignoredColumns: { header: string; reason: string }[];
}
