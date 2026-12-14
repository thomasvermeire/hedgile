/**
 * Terms and price match (story 6b1d7e86): reads what `termsMatch` (terms-match.ts, pure) compares. Called by
 * `getInvoiceReconciliation` with the invoice and contract it already loaded, so it adds ONE database call
 * (the reconciliation is close to the subrequest budget): the pricing lines of the invoice's kind with their
 * metal symbol and the prices published inside each line's QP. Nothing is read for an invoice that is not
 * printed.
 */
import type { ContractDetail } from '../contracts/contracts.js';
import type { Invoice } from '../invoices/invoices.js';
import type { RecalcPenalty } from '../invoices/recalculate.js';
import type { Tenant } from '../tenancy/tenant.js';
import { add, amount, div, toDecimalString } from '../units/decimal.js';
import { termsMatch, type TermsMatch, type TermsPricingLine } from './terms-match.js';

interface LineRow {
  itemId: string;
  metal: string;
  symbol: string | null;
  referenceName: string;
  kind: 'provisional' | 'final';
  payablePct: string;
  qpMonth: string | null;
  qpStart: string | null;
  qpEnd: string | null;
  qpEstimated: boolean;
  /** USD/kg of every price published (not flagged) from QP start to QP end. */
  prices: string[] | null;
}

/**
 * Hedgile's QP price of a line: the plain average of the prices published inside its QP (a price is only
 * ever stored on a publication day of the reference), exact, as the three-way match's `qpPrice` averages.
 */
export function qpAverage(prices: readonly string[] | null): string | null {
  if (!prices || prices.length === 0) return null;
  const sum = prices.reduce((s, p) => add(s, amount(p)), amount('0'));
  return toDecimalString(div(sum, amount(String(prices.length))), 12);
}

export async function invoiceTermsMatch(
  tenant: Tenant,
  input: {
    invoice: Invoice;
    contract: ContractDetail;
    /** The penalty engine's amount for the invoice (null without a schedule), as the recalculation uses it. */
    penalty: RecalcPenalty | null;
    tolerancePct: number;
  }
): Promise<TermsMatch> {
  const { invoice, contract } = input;
  const terms = (originCountry: string | null, lines: TermsPricingLine[]) =>
    termsMatch({
      kind: invoice.kind,
      currency: invoice.currency,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate ?? null,
      invoicedPct: invoice.invoicedPct,
      printed: invoice.printed,
      penalty: input.penalty,
      tolerancePct: input.tolerancePct,
      lines,
      contract: {
        currency: contract.currency,
        provisionalPct: contract.provisionalPct,
        paymentDaysProvisional: contract.paymentDaysProvisional,
        paymentDaysFinal: contract.paymentDaysFinal,
        incoterm: contract.incoterm ?? null,
        incotermPlace: contract.incotermPlace ?? null,
        incotermVersion: contract.incotermVersion ?? null,
        originCountry,
        charges: contract.charges,
        hasPenaltySchedule: (contract.penalties?.length ?? 0) > 0,
      },
    });
  if (!invoice.printed) return terms(null, []);

  // Every payable metal has one provisional and one final pricing line: the invoice's kind picks it. With
  // several items only the item of the invoice's delivery (its call-off) counts.
  const rows = await tenant.db.query<LineRow>(
    `SELECT l.item_id AS "itemId", l.metal, m.symbol, r.name AS "referenceName", l.kind,
            trim_scale(l.payable_pct)::text AS "payablePct", substr(l.qp_start, 1, 7) AS "qpMonth",
            l.qp_start AS "qpStart", l.qp_end AS "qpEnd", l.qp_estimated AS "qpEstimated",
            (SELECT json_agg(p.value::text ORDER BY p.price_date) FROM prices p
              WHERE p.organisation_id = l.organisation_id AND p.metal_reference_id = l.metal_reference_id
                AND p.price_date >= l.qp_start AND p.price_date <= l.qp_end
                AND p.review_status <> 'flagged') AS prices
       FROM pricing_lines l
       JOIN metal_references r ON r.id = l.metal_reference_id AND r.organisation_id = l.organisation_id
       LEFT JOIN metals m ON m.name = l.metal AND m.organisation_id = l.organisation_id
      WHERE l.organisation_id = $1 AND l.contract_id = $2 AND l.kind = $3
        AND ($4::text IS NULL OR NOT EXISTS (
              SELECT 1 FROM deliveries d JOIN call_offs co ON co.id = d.call_off_id
               WHERE d.organisation_id = $1 AND d.id = $4 AND co.item_id <> l.item_id))
      ORDER BY l.item_id, r.name`,
    [tenant.organisationId, contract.id, invoice.kind, invoice.deliveryId]
  );
  const itemId = rows[0]?.itemId;
  const item =
    contract.items.length === 1 ? contract.items[0] : contract.items.find((i) => i.id === itemId);
  return terms(
    item?.originCountry ?? null,
    rows.map((l) => ({
      symbol: l.symbol ?? l.metal,
      referenceName: l.referenceName,
      kind: l.kind,
      payablePct: l.payablePct,
      qpMonth: l.qpMonth,
      qpStart: l.qpStart,
      qpEnd: l.qpEnd,
      qpEstimated: l.qpEstimated,
      priceKg: qpAverage(l.prices),
    }))
  );
}
