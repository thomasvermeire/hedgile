import type { Tenant } from '../tenancy/tenant.js';

/** The organisation's metals: name ("Nickel", as a metal reference carries it) to symbol ("Ni"). */
export async function metalSymbols(tenant: Tenant): Promise<Map<string, string>> {
  const rows = await tenant.db.query<{ name: string; symbol: string }>(
    'SELECT name, symbol FROM metals WHERE organisation_id = $1',
    [tenant.organisationId]
  );
  return new Map(rows.map((r) => [r.name, r.symbol]));
}
