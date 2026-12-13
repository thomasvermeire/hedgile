import { describe, expect, it } from 'vitest';
import type { ContractChecks } from '../checks/contract-checks.server';
import { addAnalysis, createSpecimen, get, setupApp, type Setup } from '../checks/test-support';
import { call } from '../test/context';
import type { ActiveQuality } from './analysis';
import type { QualityStage } from './stages';

const quality = [
  { element: 'H2O', percentage: '46', basis: 'NWW', minPct: '40', maxPct: '50' },
  { element: 'Ni', percentage: '40', basis: 'NDW', minPct: '38', maxPct: '42' },
  { element: 'Co', percentage: '4', basis: 'NDW', minPct: '2', maxPct: '5', contractualPct: '3.5' },
  { element: 'As', percentage: '0', basis: 'NDW', minPct: null, maxPct: '0.5' },
] as const;

const activeQuality = (s: Setup, lotId: string) =>
  get<ActiveQuality>(s, `/api/lots/${lotId}/active-quality`);

async function setStage(s: Setup, id: string, active: boolean) {
  const res = await call(s.t.app, s.t.env, 'PUT', `/api/quality-stages/${id}/active`, {
    cookie: s.cookie,
    body: { active },
  });
  if (res.status !== 200) throw new Error(`${res.status} ${await res.text()}`);
}

describe('Contractual (CA) as a quality stage', () => {
  it('AC1: Settings > Quality stages lists Contractual (CA) between Typical and Provisional', async () => {
    const s = await setupApp();
    const { stages } = await get<{ stages: QualityStage[] }>(s, '/api/quality-stages');
    const codes = stages.map((x) => x.code);
    expect(codes.indexOf('CA')).toBe(codes.indexOf('TA') + 1);
    expect(codes.indexOf('PA')).toBe(codes.indexOf('CA') + 1);
    expect(stages.find((x) => x.code === 'CA')).toMatchObject({
      name: 'Contractual',
      status: 'active',
    });
    // the precedence is read from the active stages in this order: Typical, Contractual, Provisional, Final
    expect(stages.filter((x) => x.status === 'active').map((x) => x.name)).toEqual([
      'Typical',
      'Contractual',
      'Provisional',
      'Final',
    ]);
  });

  it('AC1: the code CA is taken, so a second stage cannot use it', async () => {
    const s = await setupApp();
    const res = await call(s.t.app, s.t.env, 'POST', '/api/quality-stages', {
      cookie: s.cookie,
      body: { code: 'CA', name: 'Other', description: '', sortOrder: '' },
    });
    expect(res.status).toBe(400);
  });

  it('AC4: a lot with no PA or FA takes its quality from the contract, impurities included, before Typical', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s, { quality: quality as never });
    const q = await activeQuality(s, chain.lotId);
    expect(q.stage?.code).toBe('CA');
    expect(q.source).toBe('contractual');
    expect(q.lines).toEqual([
      { element: 'H2O', percentage: '50', basis: 'NWW' },
      { element: 'Ni', percentage: '38', basis: 'NDW' },
      { element: 'Co', percentage: '3.5', basis: 'NDW' },
      { element: 'As', percentage: '0.5', basis: 'NDW' },
    ]);
    // the per-element kinds are what a penalty engine (not built yet) would read
    expect(q.contractual?.map((v) => [v.element, v.kind, v.source])).toEqual([
      ['H2O', 'moisture', 'max'],
      ['Ni', 'payable', 'min'],
      ['Co', 'payable', 'stated'],
      ['As', 'impurity', 'max'],
    ]);
  });

  it('AC4: a provisional analysis wins over the contractual one, and the final one over both', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s, { quality: quality as never });
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '48', ni: '38.7', co: '2.5' });
    expect((await activeQuality(s, chain.lotId)).stage?.code).toBe('PA');
    await addAnalysis(s, chain.lotId, 'qs_fa', { h2o: '48.06', ni: '38.26', co: '2.39' });
    expect((await activeQuality(s, chain.lotId)).stage?.code).toBe('FA');
  });

  it('AC4: with CA deactivated, or a contract with no Contractual analysis, the typical analysis stands', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s, { quality: quality as never });
    await setStage(s, 'qs_ca', false);
    expect((await activeQuality(s, chain.lotId)).stage?.code).toBe('TA');
    const plain = await createSpecimen(s);
    expect((await activeQuality(s, plain.lotId)).source).toBe('typical');
  });

  it('AC5: the lot quality check still reads its limits from the Contractual min and max', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s, { quality: quality as never });
    await addAnalysis(s, chain.lotId, 'qs_pa', { h2o: '52', ni: '37.5', co: '2.5' });
    const checks = await get<ContractChecks>(s, `/api/checks/contracts/${chain.contractId}`);
    const lot = checks.spec.lots[0];
    expect(lot?.lines.map((l) => [l.element, l.minPct, l.maxPct, l.status])).toEqual([
      ['H2O', '40', '50', 'above_max'],
      ['Ni', '38', '42', 'below_min'],
      ['Co', '2', '5', 'within'],
      ['As', null, '0.5', 'not_analysed'],
    ]);
  });
});

describe('Contractual value stored with the contract (AC2)', () => {
  it('AC2: the value is saved next to min and max and read back; none stays null', async () => {
    const s = await setupApp();
    const chain = await createSpecimen(s, { quality: quality as never });
    const detail = await get<{
      items: { quality: { element: string; contractualPct: string | null }[] }[];
    }>(s, `/api/contracts/${chain.contractId}`);
    expect(detail.items[0]?.quality.map((q) => [q.element, q.contractualPct])).toEqual([
      ['H2O', null],
      ['Ni', null],
      ['Co', '3.5'],
      ['As', null],
    ]);
  });
});
