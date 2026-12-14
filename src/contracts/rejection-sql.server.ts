/**
 * The SQL fragment that reads a lot's rejection decision (story 6b1e8e1a) as one JSON value inside the
 * query that already reads the lot, so no extra database call (Worker subrequest budget). `lot` is the
 * alias of the lots table; `asOf` an optional SQL expression for a date (only a decision posted on or
 * before it counts, e.g. a valuation run's date). NULL when the lot has no decision.
 */
export function rejectionDecisionJson(lot: string, asOf: string | null = null): string {
  return `(SELECT json_build_object('decision', r.decision, 'extraCosts', r.extra_costs::text,
            'currency', r.currency, 'note', r.note, 'decidedBy', r.decided_by,
            'decidedByName', COALESCE(u.name, u.email), 'postingDate', r.posting_date,
            'systemDate', r.system_date)
       FROM lot_rejection_decisions r LEFT JOIN users u ON u.id = r.decided_by
      WHERE r.organisation_id = ${lot}.organisation_id AND r.lot_id = ${lot}.id${
        asOf ? ` AND (${asOf} IS NULL OR r.posting_date <= ${asOf})` : ''
      })`;
}
