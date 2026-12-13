import { beforeEach, describe, expect, it } from 'vitest';
import type { ContractDetail, QualityLine } from '../contracts/contracts';
import { json, sampleContract, setupApp, type Setup } from '../contracts/test-support';
import { call } from '../test/context';
import { applyMigrations, readMigrationFiles } from '../../scripts/migrate';
import { PGlite } from '@electric-sql/pglite';
import { conversionProblem, sameBasis } from './call-off-basis';
import type { CallOff } from './deliveries';

const q = (element: string, percentage: string, basis: 'NWW' | 'NDW'): QualityLine => ({
  element,
  percentage,
  basis,
});
const typical = [q('H2O', '46', 'NWW'), q('Ni', '40', 'NDW'), q('Co', '4', 'NDW')];
const contained = (element: string) => ({ basis: 'contained_metal' as const, element });
const wet = { basis: 'wet_product' as const, element: null };
const dry = { basis: 'dry_product' as const, element: null };

describe('conversionProblem', () => {
  it('AC1 the same basis needs no conversion, whatever the quality', () => {
    expect(sameBasis(contained('Ni'), contained('ni'))).toBe(true);
    expect(conversionProblem(wet, wet, [])).toBeNull();
    expect(conversionProblem(contained('Ni'), contained('Ni'), [])).toBeNull();
  });

  it('AC1 wet <-> dry needs the moisture of the item', () => {
    expect(conversionProblem(wet, dry, typical)).toBeNull();
    expect(conversionProblem(dry, wet, typical)).toBeNull();
    expect(conversionProblem(wet, dry, [q('Ni', '40', 'NDW')])).toMatch(/no moisture/);
    expect(conversionProblem(wet, dry, [q('H2O', '0', 'NWW')])).toMatch(/no moisture/);
  });

  it('AC1 contained metal needs the element in the quality, and moisture when the bases differ', () => {
    expect(conversionProblem(contained('Ni'), wet, typical)).toBeNull();
    expect(conversionProblem(contained('Ni'), dry, typical)).toBeNull();
    // Ni stated on NDW, product wet: needs H2O
    expect(conversionProblem(contained('Ni'), wet, [q('Ni', '40', 'NDW')])).toMatch(/moisture/);
    // Ni on NDW and dry product: no moisture needed
    expect(conversionProblem(contained('Ni'), dry, [q('Ni', '40', 'NDW')])).toBeNull();
    // Ni on NWW and wet product: no moisture needed
    expect(conversionProblem(wet, contained('Ni'), [q('Ni', '20', 'NWW')])).toBeNull();
    expect(conversionProblem(wet, contained('Cu'), typical)).toMatch(/no Cu/);
    expect(conversionProblem(wet, contained('Ni'), [q('Ni', '0', 'NDW')])).toMatch(/no Ni/);
    expect(conversionProblem(contained('Ni'), contained('Co'), typical)).toBeNull();
    expect(conversionProblem(contained('Ni'), contained('Cu'), typical)).toMatch(/no Cu/);
    expect(
      conversionProblem(contained('Ni'), contained('Co'), [
        q('Ni', '40', 'NDW'),
        q('Co', '3', 'NWW'),
      ])
    ).toMatch(/moisture/);
  });

  it('AC1 an item without a basis cannot convert to another', () => {
    expect(conversionProblem({ basis: null, element: null }, wet, typical)).toMatch(
      /no quantity basis/
    );
    expect(
      conversionProblem({ basis: null, element: null }, { basis: null, element: null }, [])
    ).toBeNull();
  });
});

describe('call-off quantity basis', () => {
  let s: Setup;
  let contractId: string;
  let itemId: string;

  const post = (path: string, body: unknown) =>
    call(s.t.app, s.t.env, 'POST', path, { cookie: s.cookie, body });
  const get = (path: string) => call(s.t.app, s.t.env, 'GET', path, { cookie: s.cookie });
  const body = (extra: Record<string, unknown> = {}) => ({
    contractId,
    itemId,
    quantity: '1826.872',
    unit: 'mt',
    callOffDate: '2019-02-01',
    ...extra,
  });
  async function contract(item: Record<string, unknown>) {
    const base = sampleContract() as { items: Record<string, unknown>[] };
    const res = await post('/api/contracts', {
      ...base,
      items: [{ ...base.items[0], ...item }],
    });
    expect(res.status).toBe(201);
    contractId = (await json<{ id: string }>(res)).id;
    const detail = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    itemId = detail.items[0]!.id;
  }
  const callOffs = async () =>
    (await json<{ callOffs: CallOff[] }>(await get('/api/call-offs'))).callOffs;

  beforeEach(async () => {
    s = await setupApp();
  });

  it('AC1 a call-off with no basis takes the basis of its contract item', async () => {
    await contract({ quantityBasis: 'contained_metal', quantityBasisElement: 'Ni' });
    const res = await post('/api/call-offs', body());
    expect(res.status).toBe(201);
    expect(await callOffs()).toMatchObject([
      { quantityBasis: 'contained_metal', quantityBasisElement: 'Ni' },
    ]);
  });

  it('AC1 an item without a basis gives a call-off without a basis (null)', async () => {
    await contract({});
    expect((await post('/api/call-offs', body())).status).toBe(201);
    expect(await callOffs()).toMatchObject([{ quantityBasis: null, quantityBasisElement: null }]);
  });

  it('AC1 a different basis that can be converted is stored', async () => {
    await contract({ quantityBasis: 'contained_metal', quantityBasisElement: 'Ni' });
    expect((await post('/api/call-offs', body({ quantityBasis: 'wet_product' }))).status).toBe(201);
    expect(
      (
        await post(
          '/api/call-offs',
          body({ quantityBasis: 'contained_metal', quantityBasisElement: 'Co' })
        )
      ).status
    ).toBe(201);
    const rows = await callOffs();
    expect(rows.map((r) => [r.quantityBasis, r.quantityBasisElement])).toEqual([
      ['wet_product', null],
      ['contained_metal', 'Co'],
    ]);
  });

  it('AC1 refuses a basis that cannot be converted, with a message on the field', async () => {
    await contract({ quantityBasis: 'wet_product' });
    const res = await post(
      '/api/call-offs',
      body({ quantityBasis: 'contained_metal', quantityBasisElement: 'Cu' })
    );
    expect(res.status).toBe(400);
    const err = await json<{ issues: Record<string, string> }>(res);
    expect(err.issues.quantityBasis).toMatch(/no Cu/);
    expect(await callOffs()).toEqual([]);
  });

  it('AC1 refuses a contained-metal basis without element, an element on another basis and an unknown basis', async () => {
    await contract({ quantityBasis: 'wet_product' });
    const noElement = await post('/api/call-offs', body({ quantityBasis: 'contained_metal' }));
    expect(noElement.status).toBe(400);
    expect((await json<{ issues: Record<string, string> }>(noElement)).issues).toHaveProperty(
      'quantityBasisElement'
    );
    expect(
      (
        await post(
          '/api/call-offs',
          body({ quantityBasis: 'dry_product', quantityBasisElement: 'Ni' })
        )
      ).status
    ).toBe(400);
    expect((await post('/api/call-offs', body({ quantityBasis: 'kilos' }))).status).toBe(400);
  });

  it('AC1 an item without a basis refuses another basis', async () => {
    await contract({});
    const res = await post('/api/call-offs', body({ quantityBasis: 'wet_product' }));
    expect(res.status).toBe(400);
    expect((await json<{ issues: Record<string, string> }>(res)).issues.quantityBasis).toMatch(
      /no quantity basis/
    );
  });

  it('AC2 the call-off page sends the basis and the list shows it', async () => {
    await contract({ quantityBasis: 'dry_product' });
    expect((await post('/api/call-offs', body())).status).toBe(201);
    const id = (await callOffs())[0]!.id;
    const one = await json<CallOff>(await get(`/api/call-offs/${id}`));
    expect(one.quantityBasis).toBe('dry_product');
    const audit = await s.t.db.query<{ details: Record<string, unknown> }>(
      "SELECT details FROM audit_log WHERE action = 'call_off.created'"
    );
    expect(audit[0]?.details).toMatchObject({ quantityBasis: 'dry_product' });
  });
});

describe('call-off migration', () => {
  it('AC3 existing call-offs take the basis of their item, null when the item has none', async () => {
    const pg = new PGlite();
    const all = readMigrationFiles('migrations');
    const client = {
      async query(text: string, params?: unknown[]) {
        if (params && params.length > 0) return { rows: (await pg.query(text, params)).rows };
        const results = await pg.exec(text);
        return { rows: results[results.length - 1]?.rows ?? [] };
      },
    };
    await applyMigrations(
      client,
      all.filter((f) => f.name < '0031'),
      { info: () => undefined }
    );
    // Rows are set up directly; the foreign keys to master data are not what is tested.
    await pg.exec(`
      SET session_replication_role = replica;
      INSERT INTO contracts (id, organisation_id, direction, number, partner_id, start_date, end_date, currency, posting_date)
        VALUES ('c1', 'o1', 'purchase', 'PC000001', 'bp', '2019-01-01', '2019-12-31', 'USD', '2019-01-01');
      INSERT INTO contract_items (id, organisation_id, contract_id, line_no, material_id, quantity, unit)
        VALUES ('i1', 'o1', 'c1', 1, 'm', 1, 'mt'), ('i2', 'o1', 'c1', 2, 'm', 1, 'mt'), ('i3', 'o1', 'c1', 3, 'm', 1, 'mt');
      UPDATE contract_items SET quantity_basis = 'contained_metal', quantity_basis_element = 'Ni' WHERE id = 'i1';
      UPDATE contract_items SET quantity_basis = 'wet_product' WHERE id = 'i2';
      INSERT INTO call_offs (id, organisation_id, contract_id, item_id, number, quantity, unit, call_off_date, posting_date)
        VALUES ('o1', 'o1', 'c1', 'i1', 'PC000001/01', 1, 'mt', '2019-02-01', '2019-02-01'),
               ('o2', 'o1', 'c1', 'i2', 'PC000001/02', 1, 'mt', '2019-02-01', '2019-02-01'),
               ('o3', 'o1', 'c1', 'i3', 'PC000001/03', 1, 'mt', '2019-02-01', '2019-02-01');
    `);
    await applyMigrations(
      client,
      all.filter((f) => f.name.startsWith('0031')),
      { info: () => undefined }
    );
    const rows = await pg.query(
      'SELECT id, quantity_basis AS b, quantity_basis_element AS e FROM call_offs ORDER BY id'
    );
    expect(rows.rows).toEqual([
      { id: 'o1', b: 'contained_metal', e: 'Ni' },
      { id: 'o2', b: 'wet_product', e: null },
      { id: 'o3', b: null, e: null },
    ]);
    // The same CHECK as the item: the element belongs to contained metal only.
    await expect(
      pg.exec("UPDATE call_offs SET quantity_basis = 'wet_product', quantity_basis_element = 'Ni'")
    ).rejects.toThrow();
    await expect(
      pg.exec(
        "UPDATE call_offs SET quantity_basis = 'contained_metal', quantity_basis_element = NULL"
      )
    ).rejects.toThrow();
  });
});
