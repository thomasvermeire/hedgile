/**
 * The one list that says what "reset demo data" does to every table with an `organisation_id`
 * column. `pnpm db:reset` and Settings > General > Reset demo data both run the plan built from
 * it (`reset-plan.ts`), and `reset.test.ts` reads the real schema and fails when a table has no
 * entry here. Add a table's entry in the migration that creates it: one line per table.
 *
 * - `reset`: the organisation's rows are deleted; when `seeded` is true, `db/reset-demo.sql`
 *   puts the start data back (otherwise the table is empty after a reset).
 * - `keep`: the rows stay (people, access and the audit trail, which also holds the reset's own
 *   `demo.reset` row).
 *
 * The order is the order of the deletes: children before the tables they reference.
 */
export const DEMO_ORGANISATION_ID = 'org_hedgile';

export interface ResetRule {
  table: string;
  action: 'reset' | 'keep';
  /** The start data of `db/reset-demo.sql` has rows in this table. */
  seeded?: boolean;
}

const emptied = (table: string): ResetRule => ({ table, action: 'reset' });
const reseeded = (table: string): ResetRule => ({ table, action: 'reset', seeded: true });
const kept = (table: string): ResetRule => ({ table, action: 'keep' });

export const resetRules: readonly ResetRule[] = [
  // Drafts, strategic inventory, valuation runs and their snapshots
  emptied('sales_drafts'),
  emptied('reading_rules'),
  emptied('draft_readings'),
  emptied('extraction_drafts'),
  emptied('strategic_build_lots'),
  emptied('strategic_builds'),
  emptied('valuation_run_lines'),
  emptied('valuation_run_metals'),
  emptied('valuation_runs'),
  emptied('value_snapshots'),
  // Hedging and pricing lines (KNOWN lines are frozen against updates only; deletes are allowed)
  emptied('metal_hedging_lines'),
  emptied('pricing_lines'),
  // Quality, invoices and the delivery chain
  emptied('certificates'),
  emptied('analysis_elements'),
  emptied('analyses'),
  emptied('inspection_lots'),
  emptied('invoice_charges'),
  emptied('invoice_lines'),
  emptied('invoices'),
  emptied('lot_elements'),
  emptied('lots'),
  emptied('deliveries'),
  emptied('call_offs'),
  // Contracts and what hangs under them
  emptied('contract_item_quality'),
  emptied('contract_pricing_conditions'),
  emptied('contract_charges'),
  emptied('contract_other_conditions'),
  emptied('contract_penalties'),
  emptied('contract_container_limits'),
  emptied('contract_items'),
  emptied('contracts'),
  // Provenance, prices and files (the price seed brings its provenance back)
  reseeded('value_provenance'),
  reseeded('prices'),
  emptied('attachments'),
  // Master data and settings
  reseeded('storage_locations'),
  reseeded('plants'),
  reseeded('companies'),
  reseeded('material_payable_metals'),
  reseeded('material_typical_analysis'),
  reseeded('materials'),
  reseeded('business_partners'),
  reseeded('publication_holidays'),
  reseeded('publication_calendars'),
  reseeded('metal_references'),
  reseeded('book_metal_periods'),
  reseeded('book_metals'),
  reseeded('metals'),
  reseeded('quality_stages'),
  reseeded('organisation_units'),
  reseeded('organisation_parameters'),
  // Kept: people and the audit trail
  kept('memberships'),
  kept('audit_log'),
];

/** What the confirmation dialog tells the admin (kept next to the rules it describes). */
export const resetRemoves: readonly string[] = [
  'Transactions: contracts, call-offs, deliveries, lots, analyses, certificates and invoices',
  'Pricing and hedging lines',
  'Valuation runs and strategic inventory build-ups',
  'Prices after 31/12/2018, and master data and settings you changed (back to the seeded start data)',
  'Drafts from Laimon and sales contract drafts',
  'Attachments and uploaded files, also in storage',
];

export const resetKeeps: readonly string[] = [
  'Users and members (nobody loses access)',
  'The audit trail, with a new entry for this reset',
];
