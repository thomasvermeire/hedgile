/**
 * Review of flagged prices: Laimon's explanation, accepting a price and correcting it. The rule
 * (`outliers.ts`) decides the flag; Laimon only writes the explanation, and without Laimon the
 * rule-based text stands. A flagged price is out of valuation until it is accepted or corrected;
 * both re-value the open contracts priced on the reference, like any new price.
 */
import Anthropic from '@anthropic-ai/sdk';
import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import {
  chat,
  LaimonDeclinedError,
  LaimonUnavailableError,
  type LaimonDeps,
} from '../laimon/claude.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import { snapshotAfterPrices } from '../snapshots/snapshots.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { amount, equals } from '../units/decimal.js';
import type { SourceType } from '../markets/markets.js';
import type { Unit } from '../units/units.js';
import { explanationPrompt } from './outliers.js';
import { priceFromKg, priceToKg, priceUnitLabel, priceValueSchema } from './price-units.js';
import { PriceEntryError } from './prices.server.js';

/** Asks Laimon; injectable so tests need no network. */
export type Ask = (prompt: string) => Promise<string>;

/** The real Laimon: one short chat turn per flagged price. */
export function laimonPriceAsk(deps: LaimonDeps, organisation: string): Ask {
  return (text) =>
    chat(deps, [{ role: 'user', content: text }], { organisation, page: 'Price review' });
}

interface FlaggedRow {
  id: string;
  referenceId: string;
  referenceName: string;
  unit: Unit;
  date: string;
  valueKg: string;
  previousDate: string;
  previousKg: string;
  deviationPct: string | null;
  thresholdPct: string;
  explanation: string | null;
  explanationSource: 'rules' | 'laimon' | null;
  sourceType: SourceType;
}

async function flaggedPrice(tenant: Tenant, priceId: string): Promise<FlaggedRow | null> {
  return tenant.db.first<FlaggedRow>(
    `SELECT p.id, p.metal_reference_id AS "referenceId", r.name AS "referenceName",
            r.price_unit AS unit, p.price_date AS date, p.value::text AS "valueKg",
            p.review_previous_date AS "previousDate", p.review_previous_value::text AS "previousKg",
            p.review_deviation_pct AS "deviationPct", p.review_threshold_pct AS "thresholdPct",
            p.review_explanation AS explanation, p.review_explanation_source AS "explanationSource",
            p.source_type AS "sourceType"
       FROM prices p JOIN metal_references r ON r.id = p.metal_reference_id
      WHERE p.organisation_id = $1 AND p.id = $2 AND p.review_status = 'flagged'`,
    [tenant.organisationId, priceId]
  );
}

export interface PriceExplanation {
  explanation: string;
  source: 'rules' | 'laimon';
}

/**
 * Laimon's explanation of a flagged price, stored on the price. Returns null when the price is not
 * the tenant's or is not flagged. When Laimon is switched off, busy or declines, the rule-based
 * explanation written when the price was flagged stands (`source: 'rules'`). Never changes the flag
 * or any figure.
 */
export async function explainFlaggedPrice(
  tenant: Tenant,
  priceId: string,
  ask: Ask
): Promise<PriceExplanation | null> {
  const row = await flaggedPrice(tenant, priceId);
  if (!row) return null;
  const standing: PriceExplanation = {
    explanation: row.explanation ?? '',
    source: row.explanationSource ?? 'rules',
  };
  let text: string;
  try {
    text = (
      await ask(
        explanationPrompt({
          referenceName: row.referenceName,
          date: row.date,
          value: priceFromKg(row.valueKg, row.unit),
          previousDate: row.previousDate,
          previousValue: priceFromKg(row.previousKg, row.unit),
          unitLabel: priceUnitLabel(row.unit),
          deviationPct: row.deviationPct,
          thresholdPct: Number(row.thresholdPct),
        })
      )
    ).trim();
  } catch (error) {
    if (
      error instanceof LaimonUnavailableError ||
      error instanceof LaimonDeclinedError ||
      error instanceof Anthropic.APIError
    ) {
      return standing;
    }
    throw error;
  }
  if (!text) return standing;
  await tenant.db.execute(
    `UPDATE prices SET review_explanation = $3, review_explanation_source = 'laimon'
      WHERE organisation_id = $1 AND id = $2 AND review_status = 'flagged'`,
    [tenant.organisationId, priceId, text]
  );
  return { explanation: text, source: 'laimon' };
}

function notFlagged(): PriceEntryError {
  return new PriceEntryError('price', 'This price is not flagged');
}

/**
 * Accept a flagged price as it is: it counts from now on (valuation, quotational periods, hedging).
 * Audited as `price.accepted`; the open contracts priced on the reference are re-valued like for any
 * new price. Returns false when the price is not the tenant's; throws PriceEntryError when it is not
 * flagged.
 */
export async function acceptPrice(
  tenant: Tenant,
  priceId: string,
  now: Date = new Date()
): Promise<boolean> {
  const row = await flaggedPrice(tenant, priceId);
  if (!row) return (await priceExists(tenant, priceId)) ? Promise.reject(notFlagged()) : false;
  await tenant.db.batch([
    sql(
      `UPDATE prices SET review_status = 'accepted', reviewed_by = $3, reviewed_at = $4
        WHERE organisation_id = $1 AND id = $2 AND review_status = 'flagged'`,
      tenant.organisationId,
      priceId,
      tenant.userId,
      now.toISOString()
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'price.accepted',
      objectType: 'price',
      objectId: priceId,
      details: {
        referenceId: row.referenceId,
        date: row.date,
        value: priceFromKg(row.valueKg, row.unit),
        unit: row.unit,
        deviationPct: row.deviationPct,
      },
    }),
  ]);
  await snapshotAfterPrices(tenant, [row.referenceId], row.date, priceId);
  return true;
}

/**
 * Correct a flagged price: `raw` is the right price in the reference's unit. It replaces the stored
 * value (provenance records the flagged value it replaced), counts from now on and is not checked
 * again: the person who corrects it has looked at it. Audited as `price.corrected`. Returns false
 * when the price is not the tenant's; throws PriceEntryError for a bad value, a value equal to the
 * flagged one (that is accepting it) or a price that is not flagged.
 */
export async function correctPrice(
  tenant: Tenant,
  priceId: string,
  raw: unknown,
  now: Date = new Date()
): Promise<boolean> {
  const row = await flaggedPrice(tenant, priceId);
  if (!row) return (await priceExists(tenant, priceId)) ? Promise.reject(notFlagged()) : false;
  const parsed = priceValueSchema(row.unit).safeParse(raw);
  if (!parsed.success) {
    throw new PriceEntryError('value', parsed.error.issues[0]?.message ?? 'Invalid');
  }
  const flaggedValue = priceFromKg(row.valueKg, row.unit);
  const valueKg = priceToKg(parsed.data, row.unit);
  if (equals(amount(valueKg), amount(row.valueKg))) {
    throw new PriceEntryError(
      'value',
      'This is the flagged price: accept it instead of correcting it'
    );
  }
  await tenant.db.batch([
    sql(
      `UPDATE prices SET value = $3, review_status = 'corrected', reviewed_by = $4, reviewed_at = $5,
                         original_value = $6, adjusted_by = $4, adjusted_at = $5
        WHERE organisation_id = $1 AND id = $2 AND review_status = 'flagged'`,
      tenant.organisationId,
      priceId,
      valueKg,
      tenant.userId,
      now.toISOString(),
      // the value the file had, kept for the "Adjusted" mark; a price typed by hand stays "Manual"
      row.sourceType !== 'manual' ? row.valueKg : null
    ),
    provenanceStatement(tenant, {
      objectType: 'price',
      objectId: priceId,
      field: 'value',
      value: `${parsed.data} ${priceUnitLabel(row.unit)}`,
      trigger: 'manual',
      mode: 'manual',
      formula: 'corrected price',
      inputs: [
        {
          name: 'flagged price',
          value: `${flaggedValue} ${priceUnitLabel(row.unit)}`,
          source: `${row.deviationPct ?? 'n/a'}% against ${row.previousDate}`,
        },
      ],
    }),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'price.corrected',
      objectType: 'price',
      objectId: priceId,
      details: {
        referenceId: row.referenceId,
        date: row.date,
        oldValue: flaggedValue,
        newValue: parsed.data,
        unit: row.unit,
      },
    }),
  ]);
  await snapshotAfterPrices(tenant, [row.referenceId], row.date, priceId);
  return true;
}

async function priceExists(tenant: Tenant, priceId: string): Promise<boolean> {
  const row = await tenant.db.first('SELECT 1 FROM prices WHERE organisation_id = $1 AND id = $2', [
    tenant.organisationId,
    priceId,
  ]);
  return row !== null;
}
