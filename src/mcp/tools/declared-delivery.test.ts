import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import type { DeclaredFigures } from '../../deliveries/declared';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

interface Row {
  id: string;
  declared: DeclaredFigures;
}

let provider: FakeLaimonId;
let s: Setup;
let h: McpHarness;
let token: string;
let specimen: Awaited<ReturnType<typeof createSpecimen>>;

beforeEach(async () => {
  provider = await createFakeLaimonId();
  s = await setupAppWith({ fetch: provider.fetch, env: provider.settings });
  await s.t.db.execute('UPDATE users SET issuer = $1', [provider.issuer]);
  h = harnessOn(s.t, provider);
  token = await h.token('u1');
  specimen = await createSpecimen(s);
});

describe('Claude: declared figures of a delivery', () => {
  it('AC1 create_delivery stores the declared figures; get_contract and list_process_objects return them, unknown ones null', async () => {
    const made = await h.callTool<{ id: string }>(token, 'create_delivery', {
      delivery: {
        callOffId: specimen.callOffId,
        deliveryDate: '2018-12-20',
        postingDate: '2018-12-20',
        declaredQuantity: '1826.87200',
        declaredUnit: 'mt',
        declaredSource: 'seller_declaration',
        declaredH2oPct: '48',
        declaredAssays: [
          { element: 'Ni', percentage: '38.7' },
          { element: 'Co', percentage: '2.5' },
        ],
      },
    });
    expect(made.isError, made.text).toBe(false);
    const contract = await h.callTool<{ deliveries: Row[] }>(token, 'get_contract', {
      contract: specimen.contractId,
    });
    const declared = contract.data.deliveries.find((d) => d.id === made.data.id)?.declared;
    expect(declared).toMatchObject({
      quantity: '1826.872',
      unit: 'mt',
      source: 'seller_declaration',
      h2oPct: '48',
      stage: { code: 'PA' },
      dmt: '949.97344',
    });
    expect(declared?.assays.map((a) => [a.element, a.quantity, a.unit])).toEqual([
      ['Ni', '367.63972', 'mt'],
      ['Co', '52358.32336', 'lb'],
    ]);
    const list = await h.callTool<{ items: Row[] }>(token, 'list_process_objects', {
      kind: 'deliveries',
      contractId: specimen.contractId,
    });
    expect(list.data.items.find((d) => d.id === made.data.id)?.declared.dmt).toBe('949.97344');
    // The specimen's own delivery declares nothing: every figure null, never 0.
    expect(list.data.items.find((d) => d.id === specimen.deliveryId)?.declared).toMatchObject({
      quantity: null,
      unit: null,
      source: null,
      h2oPct: null,
      nwwKg: null,
      dmt: null,
      assays: [],
    });
  });

  it('AC1 create_delivery refuses a declared weight without its unit', async () => {
    const bad = await h.callTool(token, 'create_delivery', {
      delivery: {
        callOffId: specimen.callOffId,
        deliveryDate: '2018-12-20',
        declaredQuantity: '10',
      },
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/unit/);
  });
});
