/**
 * What the migrations cannot say: which group an entity belongs to, which system is master for it
 * and which external sources feed it. The page draws the tables and links from the migrations
 * themselves (`parse.ts`); this file only classifies them, and a test fails when a table is missing
 * here or a name here no longer exists, so a new table cannot be added without deciding who is
 * master for it.
 *
 * Master and slave: the master system is where a record is created and changed; every other system
 * holds a copy (slave). Hedgile is master for market data, pricing, hedging, valuation and its own
 * settings. The ERP is master for master data, orders, goods receipts and invoices, and the
 * inspectors for analyses and certificates; until the connections in Settings > Connections go live
 * these records are typed in or confirmed from a Laimon draft in Hedgile, but the model treats
 * Hedgile as their slave so that the later connection does not change the model.
 */

export type SystemId = 'hedgile' | 'erp' | 'inspectors' | 'laimonid';

export interface System {
  id: SystemId;
  name: string;
  /** External systems are drawn as source boxes next to the diagram. */
  external: boolean;
}

export const systems: Record<SystemId, System> = {
  hedgile: { id: 'hedgile', name: 'Hedgile', external: false },
  erp: { id: 'erp', name: 'ERP', external: true },
  inspectors: { id: 'inspectors', name: 'Inspectors', external: true },
  laimonid: { id: 'laimonid', name: 'LaimonID', external: true },
};

export interface EntityGroup {
  id: string;
  label: string;
  /** The system that is master for every table of the group (unless `tableMaster` says otherwise). */
  master: SystemId;
  tables: string[];
}

/** In drawing order: the process from master data to valuation, then the supporting groups. */
export const groups: EntityGroup[] = [
  {
    id: 'master-data',
    label: 'Master data',
    master: 'erp',
    tables: [
      'companies',
      'plants',
      'storage_locations',
      'materials',
      'material_payable_metals',
      'material_typical_analysis',
      'business_partners',
    ],
  },
  {
    id: 'contracts',
    label: 'Contracts and call-offs',
    master: 'erp',
    tables: [
      'contracts',
      'contract_items',
      'contract_item_quality',
      'contract_pricing_conditions',
      'contract_charges',
      'contract_container_limits',
      'call_offs',
    ],
  },
  {
    id: 'deliveries',
    label: 'Deliveries and lots',
    master: 'erp',
    tables: ['deliveries', 'lots', 'lot_elements'],
  },
  {
    id: 'quality',
    label: 'Quality',
    master: 'inspectors',
    tables: [
      'inspection_lots',
      'analyses',
      'analysis_elements',
      'delivery_analyses',
      'delivery_analysis_elements',
      'certificates',
    ],
  },
  {
    id: 'invoices',
    label: 'Invoices',
    master: 'erp',
    tables: [
      'invoices',
      'invoice_lines',
      'invoice_charges',
      'invoice_weight_lines',
      'invoice_contained_metals',
      'invoice_price_lines',
      'invoice_printed_charges',
    ],
  },
  {
    id: 'market-data',
    label: 'Market data',
    master: 'hedgile',
    tables: [
      'metals',
      'metal_references',
      'publication_calendars',
      'publication_holidays',
      'prices',
    ],
  },
  {
    id: 'hedging',
    label: 'Pricing and hedging lines',
    master: 'hedgile',
    tables: [
      'pricing_lines',
      'metal_hedging_lines',
      'contract_other_conditions',
      'contract_penalties',
      'lot_rejection_decisions',
    ],
  },
  {
    id: 'valuation',
    label: 'Valuation and variance',
    master: 'hedgile',
    tables: [
      'valuation_runs',
      'valuation_run_metals',
      'valuation_run_lines',
      'valuation_run_penalties',
      'value_snapshots',
    ],
  },
  {
    id: 'strategic',
    label: 'Strategic inventory',
    master: 'hedgile',
    tables: ['strategic_builds', 'strategic_build_lots'],
  },
  {
    id: 'books',
    label: 'Books and quality stages',
    master: 'hedgile',
    tables: ['book_metals', 'book_metal_periods', 'quality_stages'],
  },
  {
    id: 'laimon',
    label: 'Laimon drafts',
    master: 'hedgile',
    tables: ['extraction_drafts', 'draft_readings', 'reading_rules', 'sales_drafts'],
  },
  {
    id: 'platform',
    label: 'Platform and audit',
    master: 'hedgile',
    tables: [
      'organisations',
      'memberships',
      'users',
      'organisation_parameters',
      'organisation_units',
      'attachments',
      'audit_log',
      'value_provenance',
    ],
  },
];

/** A table whose master differs from its group's. */
export const tableMaster: Record<string, SystemId> = {
  users: 'laimonid',
};

/** Association between two entities that the foreign keys alone do not show as n:m. */
export const declaredManyToMany: { a: string; b: string; via: string }[] = [
  { a: 'contracts', b: 'materials', via: 'contract_items' },
];

export interface ExternalSource {
  id: string;
  name: string;
  /** What it provides, in words. */
  description: string;
  /** The system that is master for what it provides, when it is one. */
  master: SystemId | null;
  /** The groups it feeds. */
  feeds: string[];
  direction: 'inbound' | 'outbound' | 'both';
  /** Live: data flows today. Planned: the connection is not built (Settings > Connections). */
  live: boolean;
}

export const externalSources: ExternalSource[] = [
  {
    id: 'erp',
    name: 'ERP',
    description: 'Master data, purchase and sales orders, goods receipts and invoices.',
    master: 'erp',
    feeds: ['master-data', 'contracts', 'deliveries', 'invoices'],
    direction: 'both',
    live: false,
  },
  {
    id: 'market-feeds',
    name: 'Market feeds (LME, MB, FX)',
    description: 'Metal quotes and exchange rates; today typed in or uploaded as a CSV file.',
    master: null,
    feeds: ['market-data'],
    direction: 'inbound',
    live: false,
  },
  {
    id: 'inspectors',
    name: 'Inspectors and logistics',
    description: 'Analyses and certificates (SGS, Intertek), shipments and bookings.',
    master: 'inspectors',
    feeds: ['quality', 'deliveries'],
    direction: 'inbound',
    live: false,
  },
  {
    id: 'laimonid',
    name: 'LaimonID',
    description: 'Sign-in: the identity of every user.',
    master: 'laimonid',
    feeds: ['platform'],
    direction: 'inbound',
    live: true,
  },
  {
    id: 'laimon',
    name: 'Laimon (Claude)',
    description: 'Reads documents into drafts; never writes a figure itself.',
    master: null,
    feeds: ['laimon'],
    direction: 'both',
    live: true,
  },
];

export interface EntityInfo {
  group: EntityGroup;
  master: SystemId;
  /** Hedgile is master of it; otherwise Hedgile holds the copy (slave). */
  role: 'master' | 'slave';
}

/** What is known about each table; tables not in `groups` are missing. */
export function entityInfo(): Map<string, EntityInfo> {
  const info = new Map<string, EntityInfo>();
  for (const group of groups) {
    for (const table of group.tables) {
      const master = tableMaster[table] ?? group.master;
      info.set(table, { group, master, role: master === 'hedgile' ? 'master' : 'slave' });
    }
  }
  return info;
}

/** Tables in the model that are not classified above, and names above that are not tables. */
export function classificationProblems(tableNames: string[]): {
  unclassified: string[];
  unknown: string[];
} {
  const known = entityInfo();
  return {
    unclassified: tableNames.filter((t) => !known.has(t)),
    unknown: [...known.keys()].filter((t) => !tableNames.includes(t)),
  };
}
