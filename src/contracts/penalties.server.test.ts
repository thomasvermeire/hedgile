import { beforeEach, describe, expect, it } from 'vitest';
import { call } from '../test/context';
import type { ContractDetail } from './contracts';
import { createSampleContract, json, sampleContract, setupApp, type Setup } from './test-support';

const as = {
  elements: 'As',
  unit: 'pct',
  freeLimit: '0.20',
  step: '0.10',
  ratePerStep: '3.00',
  rateBasis: 'dmt',
  rejectionLimit: '0.50',
};
const pbZn = {
  elements: 'pb + zn',
  unit: 'pct',
  freeLimit: '3.0',
  step: '1.0',
  ratePerStep: '1.50',
  rateBasis: 'wmt',
  rejectionLimit: '5.0',
  proRata: true,
  cap: '12',
};
const hg = {
  elements: 'Hg',
  unit: 'ppm',
  freeLimit: '10',
  step: '1',
  ratePerStep: '0.25',
  rejectionLimit: '30',
};

describe('Impurity penalty schedule on a contract', () => {
  let s: Setup;
  const req = (method: string, path: string, body?: unknown) =>
    call(s.t.app, s.t.env, method, path, { cookie: s.cookie, ...(body ? { body } : {}) });
  const detail = async (id: string) =>
    json<ContractDetail>(await req('GET', `/api/contracts/${id}`));

  beforeEach(async () => {
    s = await setupApp();
  });

  it('AC1 rows are added, kept as decimal strings, edited and removed with the contract save', async () => {
    const id = await createSampleContract(s, { penalties: [as, pbZn] });
    expect((await detail(id)).penalties).toEqual([
      {
        lineNo: 1,
        itemLineNo: null,
        elements: 'As',
        unit: 'pct',
        freeLimit: '0.2',
        step: '0.1',
        ratePerStep: '3',
        currency: 'USD',
        rateBasis: 'dmt',
        rejectionLimit: '0.5',
        proRata: false,
        cap: null,
      },
      {
        // an element sum is one row over several elements, written as it is typed
        lineNo: 2,
        itemLineNo: null,
        elements: 'Pb+Zn',
        unit: 'pct',
        freeLimit: '3',
        step: '1',
        ratePerStep: '1.5',
        currency: 'USD',
        rateBasis: 'wmt',
        rejectionLimit: '5',
        proRata: true,
        cap: '12',
      },
    ]);
    // edit one row, remove the other, add a ppm row
    const saved = await req(
      'PUT',
      `/api/contracts/${id}`,
      sampleContract({ penalties: [{ ...as, ratePerStep: '3.50' }, hg] })
    );
    expect(saved.status).toBe(200);
    const after = (await detail(id)).penalties!;
    expect(after.map((p) => [p.elements, p.unit, p.ratePerStep])).toEqual([
      ['As', 'pct', '3.5'],
      ['Hg', 'ppm', '0.25'],
    ]);
    // a row for one item only (g/dmt unit)
    const item = await req(
      'PUT',
      `/api/contracts/${id}`,
      sampleContract({
        penalties: [
          { ...hg, elements: 'Cd', unit: 'g_per_dmt', itemLineNo: 1, rejectionLimit: '' },
        ],
      })
    );
    expect(item.status).toBe(200);
    expect((await detail(id)).penalties).toMatchObject([
      { elements: 'Cd', unit: 'g_per_dmt', itemLineNo: 1, rejectionLimit: null },
    ]);
    // removing every row is a save without them
    await req('PUT', `/api/contracts/${id}`, sampleContract());
    expect((await detail(id)).penalties).toEqual([]);
  });

  it('AC1 a bad row is refused on its own line: limits, step, element, unit, currency, item, duplicates', async () => {
    const res = await req(
      'POST',
      '/api/contracts',
      sampleContract({
        penalties: [
          as,
          { ...as, elements: 'Sb', freeLimit: '-1' },
          { ...as, elements: 'Bi', step: '0' },
          { ...as, elements: 'Hg1x' },
          { ...as, elements: 'Cl', unit: 'grams' },
          { ...as, elements: 'F', rejectionLimit: '0.20' },
          { ...as, elements: 'Pb', ratePerStep: 'cheap' },
          { ...as, elements: 'Se', cap: '-2' },
        ],
      })
    );
    expect(res.status).toBe(400);
    const { issues } = await json<{ issues: Record<string, string> }>(res);
    expect(Object.keys(issues).sort()).toEqual(
      [
        'penalties.1.freeLimit',
        'penalties.2.step',
        'penalties.3.elements',
        'penalties.4.unit',
        'penalties.5.rejectionLimit',
        'penalties.6.ratePerStep',
        'penalties.7.cap',
      ].sort()
    );
    expect(issues['penalties.5.rejectionLimit']).toBe(
      'The rejection limit must be above the free limit'
    );
    // checks across the whole schedule run once every row is readable
    const across = await req(
      'POST',
      '/api/contracts',
      sampleContract({
        penalties: [
          as,
          { ...as, elements: 'Cd', currency: 'EUR' },
          { ...as, elements: 'Zn', itemLineNo: 3 },
          { ...as },
        ],
      })
    );
    expect(across.status).toBe(400);
    const crossed = (await json<{ issues: Record<string, string> }>(across)).issues;
    expect(Object.keys(crossed).sort()).toEqual([
      'penalties.1.currency',
      'penalties.2.itemLineNo',
      'penalties.3.elements',
    ]);
    expect(crossed['penalties.3.elements']).toBe('Each element (or sum) once');
    const list = await json<{ contracts: unknown[] }>(await req('GET', '/api/contracts'));
    expect(list.contracts).toHaveLength(0);
  });

  it('AC1 a contract with no penalty clause has an empty list, not an error', async () => {
    const id = await createSampleContract(s);
    expect((await detail(id)).penalties).toEqual([]);
  });

  it('AC4 saving penalties is audited with user, time and the rows before and after', async () => {
    const id = await createSampleContract(s, { penalties: [as] });
    const created = await s.t.db.query<{ user_id: string; created_at: string; details: unknown }>(
      `SELECT user_id, created_at, details FROM audit_log
        WHERE action = 'contract.penalties_changed' AND object_id = $1`,
      [id]
    );
    expect(created).toHaveLength(1);
    expect(created[0]?.user_id).toBe('u1');
    expect(created[0]?.created_at).toBeTruthy();
    expect(created[0]?.details).toMatchObject({
      before: [],
      after: [{ elements: 'As', freeLimit: '0.20', ratePerStep: '3.00' }],
    });
    // a save that does not change the schedule writes no penalty change (0.20 equals 0.2)
    await req('PUT', `/api/contracts/${id}`, sampleContract({ penalties: [as] }));
    const count = async () =>
      (
        await s.t.db.first<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM audit_log
            WHERE action = 'contract.penalties_changed' AND object_id = $1`,
          [id]
        )
      )?.n;
    expect(await count()).toBe(1);
    // a change records both versions, and the save row itself carries the schedule
    await req(
      'PUT',
      `/api/contracts/${id}`,
      sampleContract({ penalties: [{ ...as, ratePerStep: '4.00' }, hg] })
    );
    expect(await count()).toBe(2);
    const changed = await s.t.db.query<{ user_id: string; details: { before: unknown[] } }>(
      `SELECT user_id, details FROM audit_log
        WHERE action = 'contract.penalties_changed' AND object_id = $1 ORDER BY seq DESC`,
      [id]
    );
    expect(changed[0]?.user_id).toBe('u1');
    expect(changed[0]?.details).toMatchObject({
      before: [{ elements: 'As', ratePerStep: '3' }],
      after: [{ ratePerStep: '4.00' }, { elements: 'Hg', unit: 'ppm' }],
    });
    // removing the clause is a change too
    await req('PUT', `/api/contracts/${id}`, sampleContract());
    expect(await count()).toBe(3);
    const updated = await s.t.db.first<{ details: { penalties: unknown[] } }>(
      `SELECT details FROM audit_log WHERE action = 'contract.updated' AND object_id = $1
        ORDER BY seq DESC LIMIT 1`,
      [id]
    );
    expect(updated?.details.penalties).toEqual([]);
  });

  it('each row has provenance for its rate', async () => {
    const id = await createSampleContract(s, { penalties: [as, hg] });
    const prov = await json<{ latest: { value: string; trigger: string; formula: string } }>(
      await req('GET', `/api/provenance?objectType=contract&objectId=${id}&field=penalty:2`)
    );
    expect(prov.latest).toMatchObject({
      value: '0.25',
      trigger: 'pricing_conditions',
      formula: 'impurity penalty for Hg: rate per step above the free limit',
    });
  });
});
