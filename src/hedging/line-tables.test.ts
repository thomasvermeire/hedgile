import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import type { ContractOverview } from '../contracts/overview';
import { overviewFigures } from '../contracts/overview';
import type { Tenant } from '../tenancy/tenant';
import { call, createTestEnv, signedInCookie } from '../test/context';
import { createApp } from '../server/app';
import { createTestDb, type TestDb } from '../test/db';
import { changeHedgingLine } from './change.server';
import { WORKBOOK } from './fixtures/quote-table';
import { hedgingLinesFor, listMetalPricingLines } from './hedging.server';
import { displayQuantities, displayQuantity } from './display-quantity';
import { hedgingSections, pricingSections, priceSource } from './line-tabs';
import { hedgingTotals } from './lines';
import { listHedgingLineRows } from './overview.server';
import { COBALT_REF, NICKEL_REF, hedgileWithQuoteTable } from './test-support';
import { groupReversals, hedgingUrl, type HedgingOverview } from './views';

const P = WORKBOOK.purchase;

function deal(): Record<string, unknown> {
  return sampleContract({
    direction: 'purchase',
    partnerId: 'bp_glencore',
    startDate: WORKBOOK.contractDate,
    endDate: '2019-12-31',
    deliveryDate: WORKBOOK.deliveryDate,
    items: [
      {
        materialId: 'mat_m0001',
        quantity: P.quantityKgProduct,
        unit: 'kg',
        pricing: [
          {
            metalReferenceId: NICKEL_REF,
            payablePct: '70',
            qpRule: 'month_average',
            qpOffset: 1,
          },
          {
            metalReferenceId: COBALT_REF,
            payablePct: '46',
            qpRule: 'fixed_month',
            qpMonth: '2019-04',
          },
        ],
      },
    ],
  });
}

describe('pricing and hedging line tables', () => {
  let db: TestDb;
  let tenant: Tenant;
  let env: Env;
  let cookie: string;
  let app: ReturnType<typeof createApp>;
  let contractId: string;

  const get = (path: string) => call(app, env, 'GET', path, { cookie });
  const lines = async (query: string) =>
    ((await (await get(`/api/hedging/lines${query}`)).json()) as HedgingOverview).lines;

  beforeEach(async () => {
    db = await createTestDb();
    tenant = await hedgileWithQuoteTable(db);
    env = createTestEnv();
    app = createApp({ db: () => db });
    cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
    contractId = await createContract(tenant, deal(), WORKBOOK.contractDate);
  });
  afterEach(async () => {
    await db.close();
  });

  it('AC1 the contract overview carries its pricing lines and hedging lines with every figure explained', async () => {
    const overview = (await (
      await get(`/api/contracts/${contractId}/overview`)
    ).json()) as ContractOverview;
    expect(
      overview.metalPricingLines
        .filter((l) => l.kind === 'final')
        .map((l) => [l.metal, l.hedgingLineCount])
    ).toEqual([
      ['Nickel', 22],
      ['Cobalt', 7],
    ]);
    expect(overview.hedgingLines).toHaveLength(29);
    expect(overview.hedgingLines[0]).toMatchObject({
      contractNumber: overview.contract.number,
      side: 'buy',
      lineKind: 'physical',
      market: 'LME',
      qpType: 'avg',
      qpMonth: '2019-01',
      currency: 'USD',
    });
    const missing: string[] = [];
    for (const f of overviewFigures(overview)) {
      const q = new URLSearchParams({ ...f });
      if ((await get(`/api/provenance?${q.toString()}`)).status !== 200) {
        missing.push(`${f.objectType} ${f.field}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('S-AC5: the overview carries the price display decimals (default 5), a new parameter apart from the rounding rules', async () => {
    const read = async () =>
      (await (await get(`/api/contracts/${contractId}/overview`)).json()) as ContractOverview;
    expect((await read()).priceDecimals).toBe(5);
    await db.execute(
      "INSERT INTO organisation_parameters (organisation_id, key, value) VALUES ('org_hedgile', 'price_display_decimals', '3')"
    );
    const overview = await read();
    expect(overview.priceDecimals).toBe(3);
    // Calculations are untouched: the stored price keeps its precision.
    expect(overview.metalPricingLines[0]?.price).toMatch(/\d+\.\d{6,}/);
  });

  it('AC2 PC000001 carries the quantity decimals (default 3): 355,000.000 kg Ni, 35,500.000 kg Co, hedging lines that add up', async () => {
    const overview = (await (
      await get(`/api/contracts/${contractId}/overview`)
    ).json()) as ContractOverview;
    expect(overview.contract.number).toBe('PC000001');
    expect(overview.quantityDecimals).toBe(3);
    const finals = overview.metalPricingLines.filter((l) => l.kind === 'final');
    expect(
      finals.map((l) => [
        l.metal,
        displayQuantity(l.quantityKg ?? '0', overview.quantityDecimals ?? 0),
      ])
    ).toEqual([
      ['Nickel', '355,000.000'],
      ['Cobalt', '35,500.000'],
    ]);
    const shown = displayQuantities(
      overview.hedgingLines.map((l) => ({ quantityKg: l.quantityKg, group: l.pricingLineId })),
      3
    );
    const ni = overview.hedgingLines
      .map((l, i) => ({ l, q: shown.lines[i] }))
      .filter(({ l }) => l.metal === 'Nickel' && l.qpMonth === '2019-01')
      .map(({ q }) => q);
    expect(ni.slice(0, 21)).toEqual(Array<string>(21).fill('16136.364'));
    expect(ni[21]).toBe('16136.356');
    expect(shown.total).toBe('390500.000');

    await db.execute(
      "INSERT INTO organisation_parameters (organisation_id, key, value) VALUES ('org_hedgile', 'quantity_display_decimals', '1')"
    );
    expect(
      ((await (await get(`/api/contracts/${contractId}/overview`)).json()) as ContractOverview)
        .quantityDecimals
    ).toBe(1);
  });

  it('AC3 the quantity display decimals change no stored value or calculation (quantityDecimals 5, half up)', async () => {
    const read = async () =>
      (await (await get(`/api/contracts/${contractId}/overview`)).json()) as ContractOverview;
    const figures = (o: ContractOverview) => ({
      pricing: o.metalPricingLines.map((l) => [l.id, l.quantityKg, l.price]),
      hedging: o.hedgingLines.map((l) => [l.id, l.quantityKg, l.price]),
    });
    const before = await read();
    expect(before.metalPricingLines.find((l) => l.kind === 'final')?.quantityKg).toBe(
      '355000.00000'
    );
    expect(before.hedgingLines.every((l) => /^-?\d+\.\d{5}$/.test(l.quantityKg))).toBe(true);
    expect(hedgingTotals(before.hedgingLines).quantityKg).toBe('390500.00000');
    await db.execute(
      "INSERT INTO organisation_parameters (organisation_id, key, value) VALUES ('org_hedgile', 'quantity_display_decimals', '0')"
    );
    // a contract saved with the parameter set still stores 5 decimals; this one's figures do not move
    const second = await createContract(tenant, deal(), WORKBOOK.contractDate);
    expect(
      (await listMetalPricingLines(tenant, { contractId: second, kind: 'final' })).map(
        (l) => l.quantityKg
      )
    ).toEqual(['355000.00000', '35500.00000']);
    const after = await read();
    expect(after.quantityDecimals).toBe(0);
    expect(figures(after)).toEqual(figures(before));
    expect(
      (await listMetalPricingLines(tenant, { contractId, kind: 'final' })).map((l) => l.quantityKg)
    ).toEqual(['355000.00000', '35500.00000']);
  });

  it('AC1 PC000001 Pricing lines tab: a Nickel and a Cobalt section, each provisional first and final second, every row priced (AC3)', async () => {
    const overview = (await (
      await get(`/api/contracts/${contractId}/overview`)
    ).json()) as ContractOverview;
    const sections = pricingSections(overview.metalPricingLines);
    expect(sections.map((s) => [s.metal, s.market, s.chip, s.lines.map((l) => l.kind)])).toEqual([
      // this fixture's delivery date is confirmed, so the Ni M+1 QP is no estimate
      ['Nickel', 'LME', 'QP confirmed', ['provisional', 'final']],
      ['Cobalt', 'MB', 'QP fixed by contract', ['provisional', 'final']],
    ]);
    const lines = sections.flatMap((s) => s.lines);
    // every row shows a price and where it comes from
    expect(lines.every((l) => l.price !== null && priceSource(l) !== 'NO PRICE')).toBe(true);
    expect(lines.map((l) => [l.metal, l.kind, l.hedgingLineCount])).toEqual([
      ['Nickel', 'provisional', 0],
      ['Nickel', 'final', 22],
      ['Cobalt', 'provisional', 0],
      ['Cobalt', 'final', 7],
    ]);
  });

  it('AC2 a contract whose delivery date is not confirmed shows the Ni section as Estimated QP, Co stays fixed by contract', async () => {
    // Ni M+1 of the holding and title certificate, whose date is not known yet: the QP is an estimate
    const body = deal() as { items: { pricing: Record<string, unknown>[] }[] };
    const item = body.items[0] as { pricing: Record<string, unknown>[] };
    item.pricing[0] = { ...item.pricing[0], qpEvent: 'holding_title_certificate' };
    const estimated = await createContract(tenant, body, WORKBOOK.contractDate);
    const overview = (await (
      await get(`/api/contracts/${estimated}/overview`)
    ).json()) as ContractOverview;
    expect(pricingSections(overview.metalPricingLines).map((s) => [s.metal, s.chip])).toEqual([
      ['Nickel', 'Estimated QP'],
      ['Cobalt', 'QP fixed by contract'],
    ]);
    const ni = hedgingSections(overview.hedgingLines, overview.metalPricingLines, 3)[0];
    // an estimated QP is never fixed
    expect([ni?.chip, ni?.fixed.count, ni?.open.count]).toEqual(['Estimated QP', 0, 22]);
  });

  it('AC7 PC000001 Hedging lines tab: Total Ni 22 / 355,000.000 kg and Co 7 / 35,500.000 kg; Fixed and Not yet fixed add up to it', async () => {
    const overview = (await (
      await get(`/api/contracts/${contractId}/overview`)
    ).json()) as ContractOverview;
    const sections = hedgingSections(
      overview.hedgingLines,
      overview.metalPricingLines,
      overview.quantityDecimals ?? 3
    );
    expect(sections.map((s) => [s.metal, s.total.count, s.total.kg, s.quoteDays, s.chip])).toEqual([
      ['Nickel', 22, '355000.000', 22, 'QP confirmed'],
      ['Cobalt', 7, '35500.000', 7, 'QP fixed by contract'],
    ]);
    for (const s of sections) {
      expect(s.fixed.count + s.open.count).toBe(s.total.count);
      // fixed = KNOWN; an estimated QP is never fixed
      expect(s.fixed.rows.every((r) => r.line.status === 'KNOWN')).toBe(true);
      expect(s.open.rows.every((r) => r.line.status !== 'KNOWN')).toBe(true);
    }
    // the delivery date is confirmed and January 2019 is published: every Ni line is fixed
    expect([sections[0]?.fixed.count, sections[0]?.open.count]).toEqual([22, 0]);
    const ni = sections[0]?.fixed.rows.map((r) => r.shownKg) ?? [];
    expect(ni.slice(0, 21)).toEqual(Array<string>(21).fill('16136.364'));
    expect(ni[21]).toBe('16136.356');
  });

  it('AC1 the pricing lines have their own read, by contract, and a 404 for an unknown line', async () => {
    const body = (await (
      await get(`/api/hedging/pricing-lines?contract=${contractId}`)
    ).json()) as {
      pricingLines: { id: string }[];
    };
    // a provisional and a final line per metal
    expect(body.pricingLines).toHaveLength(4);
    const id = body.pricingLines[0]?.id ?? '';
    const one = (await (await get(`/api/hedging/pricing-lines/${id}`)).json()) as {
      lines: unknown[];
    };
    expect(one.lines).toHaveLength(22);
    expect((await get('/api/hedging/pricing-lines/pl_nope')).status).toBe(404);
  });

  it('AC1 Process > Hedging lists every hedging line, with its totals and filter options', async () => {
    const all = (await (await get('/api/hedging/lines')).json()) as HedgingOverview;
    expect(all.lines).toHaveLength(29);
    expect(all.totals.quantityKg).toBe('390500.00000');
    expect(all.options.metals).toEqual(['Cobalt', 'Nickel']);
    expect(all.options.qpMonths).toEqual(['2019-01', '2019-04']);
    expect(all.options.contracts.map((c) => c.id)).toEqual([contractId]);
  });

  it('AC2 filters by metal and by QP month', async () => {
    expect(await lines('?metal=Cobalt')).toHaveLength(7);
    expect(await lines('?metal=Nickel')).toHaveLength(22);
    expect(await lines('?qp=2019-04')).toHaveLength(7);
    expect(await lines('?qp=2019-01&metal=Cobalt')).toHaveLength(0);
    expect(await lines(`?contract=${contractId}`)).toHaveLength(29);
    expect(await lines('?contract=con_nope')).toHaveLength(0);
  });

  it('AC2 filters by status: KNOWN and LAST KNOWN lines add up to all of them', async () => {
    const known = await lines('?status=KNOWN');
    const last = await lines('?status=LAST_KNOWN');
    expect(known.length).toBeGreaterThan(0);
    expect(known.every((l) => l.status === 'KNOWN')).toBe(true);
    expect(last.every((l) => l.status === 'LAST_KNOWN')).toBe(true);
    expect(known.length + last.length).toBe(29);
  });

  it('AC2 a status, QP or backtrading value that does not exist is refused', async () => {
    expect((await get('/api/hedging/lines?status=MAYBE')).status).toBe(400);
    expect((await get('/api/hedging/lines?qp=January')).status).toBe(400);
    expect((await get('/api/hedging/lines?backtrading=sometimes')).status).toBe(400);
  });

  it('AC2 filters backtrading lines, which are the ones entered after their QP started', async () => {
    expect(await lines('?backtrading=yes')).toHaveLength(0);
    await createContract(tenant, deal(), '2019-03-01');
    const back = await lines('?backtrading=yes');
    expect(back).toHaveLength(22);
    expect(back.every((l) => l.metal === 'Nickel' && l.backtrading)).toBe(true);
    expect((await lines('?backtrading=no')).length).toBe(29 + 7);
  });

  it('AC2 a reversal line is grouped right after the line it reverses, with its replacement next', async () => {
    const [ni] = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const original = (await hedgingLinesFor(tenant, ni?.id ?? ''))[3];
    const { reversalId, newLineId } = await changeHedgingLine(
      tenant,
      original?.id ?? '',
      { quantityKg: '5000', reason: 'delivered quantity' },
      { today: '2026-12-08' }
    );
    const ids = (await lines('?metal=Nickel')).map((l) => l.id);
    const at = ids.indexOf(original?.id ?? '');
    expect(ids.slice(at, at + 3)).toEqual([original?.id, reversalId, newLineId]);
    const rows = await lines('?metal=Nickel');
    expect(rows[at + 1]).toMatchObject({ isReversal: true, reversesLineId: original?.id });
    expect(rows[at]).toMatchObject({ reversed: true });
  });

  it('AC2 groupReversals keeps a reversal in place when its original is filtered out', () => {
    const rows = [
      { id: 'b', isReversal: true, reversesLineId: 'a' },
      { id: 'c', isReversal: false, reversesLineId: null },
    ];
    expect(groupReversals(rows).map((r) => r.id)).toEqual(['b', 'c']);
    const pair = [
      { id: 'a', isReversal: false, reversesLineId: null },
      { id: 'c', isReversal: false, reversesLineId: null },
      { id: 'b', isReversal: true, reversesLineId: 'a' },
    ];
    expect(groupReversals(pair).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('AC2 the URLs other screens link to are stable', () => {
    expect(hedgingUrl()).toBe('/process/hedging');
    expect(hedgingUrl({ pricingLineId: 'pl_1' })).toBe('/process/hedging?pricingLine=pl_1');
    expect(
      hedgingUrl({ metal: 'Nickel', qp: '2019-01', status: 'LAST_KNOWN', backtrading: true })
    ).toBe('/process/hedging?metal=Nickel&qp=2019-01&status=LAST_KNOWN&backtrading=yes');
  });

  it('AC2 another organisation sees none of the lines', async () => {
    const other: Tenant = { ...tenant, organisationId: 'org_rival' };
    const result = await listHedgingLineRows(other);
    expect(result.lines).toEqual([]);
    expect(result.options).toEqual({ metals: [], qpMonths: [], contracts: [] });
  });
});
