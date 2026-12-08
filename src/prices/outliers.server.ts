import { getParameter } from '../parameters/parameters.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { Unit } from '../units/units.js';
import { checkOutlier, ruleExplanation } from './outliers.js';
import { priceFromKg, priceUnitLabel } from './price-units.js';

/** What a flagged price carries from the moment it is written. */
export interface NewPriceReview {
  previousDate: string;
  /** USD per kg, exact. */
  previousKg: string;
  deviationPct: string | null;
  thresholdPct: number;
  /** Hedgile's own explanation (rules); Laimon's replaces it when it answers. */
  explanation: string;
}

/** A price to compare with: its date and exact USD per kg. */
export interface Baseline {
  date: string;
  valueKg: string;
}

/**
 * The price a new price on `date` is compared with: the latest earlier price of the reference that
 * is not itself flagged (a flagged price is not trusted yet, so it is no baseline).
 */
export async function baselineBefore(
  tenant: Tenant,
  referenceId: string,
  date: string
): Promise<Baseline | null> {
  return tenant.db.first<Baseline>(
    `SELECT price_date AS date, value::text AS "valueKg" FROM prices
      WHERE organisation_id = $1 AND metal_reference_id = $2 AND price_date < $3
        AND review_status <> 'flagged'
      ORDER BY price_date DESC LIMIT 1`,
    [tenant.organisationId, referenceId, date]
  );
}

/**
 * The outlier rule applied to a price about to be written. Returns the review the price must carry
 * (it is flagged) or null (within the threshold, or no previous price). Only prices entered from now
 * on go through here; prices already stored are never reviewed afterwards. `alsoBefore` is an earlier
 * price of the same file that has not been stored yet.
 */
export async function assessNewPrice(
  tenant: Tenant,
  price: {
    referenceId: string;
    referenceName: string;
    unit: Unit;
    date: string;
    valueKg: string;
    value: string;
  },
  alsoBefore: Baseline | null = null,
  thresholdPct?: number
): Promise<NewPriceReview | null> {
  const threshold = thresholdPct ?? (await getParameter(tenant, 'price_outlier_threshold_pct'));
  const stored = await baselineBefore(tenant, price.referenceId, price.date);
  const baseline = alsoBefore && (!stored || alsoBefore.date > stored.date) ? alsoBefore : stored;
  if (!baseline) return null;
  const check = checkOutlier(baseline.valueKg, price.valueKg, threshold);
  if (!check.flagged) return null;
  return {
    previousDate: baseline.date,
    previousKg: baseline.valueKg,
    deviationPct: check.deviationPct,
    thresholdPct: threshold,
    explanation: ruleExplanation({
      referenceName: price.referenceName,
      date: price.date,
      value: price.value,
      previousDate: baseline.date,
      previousValue: priceFromKg(baseline.valueKg, price.unit),
      unitLabel: priceUnitLabel(price.unit),
      deviationPct: check.deviationPct,
      thresholdPct: threshold,
    }),
  };
}
