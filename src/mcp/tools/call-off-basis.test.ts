import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

interface Row {
  id: string;
  quantityBasis: string | null;
  quantityBasisElement: string | null;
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
  // The specimen's item states its quantity as contained Ni (as PC000001), set on the item.
  await s.t.db.execute(
    "UPDATE contract_items SET quantity_basis = 'contained_metal', quantity_basis_element = 'Ni' WHERE id = $1",
    [specimen.itemId]
  );
});

const callOff = (extra: Record<string, unknown> = {}) => ({
  callOff: {
    contractId: specimen.contractId,
    itemId: specimen.itemId,
    quantity: '100',
    unit: 'mt',
    callOffDate: '2018-11-20',
    postingDate: '2018-11-20',
    ...extra,
  },
});

describe('Claude: call-off quantity basis', () => {
  it('AC2 create_call_off takes the item basis by default and returns it', async () => {
    const { data, isError, text } = await h.callTool<Row>(token, 'create_call_off', callOff());
    expect(isError, text).toBe(false);
    expect(data).toMatchObject({ quantityBasis: 'contained_metal', quantityBasisElement: 'Ni' });
  });

  it('AC2 create_call_off accepts a convertible basis and refuses one that cannot be converted', async () => {
    const ok = await h.callTool<Row>(
      token,
      'create_call_off',
      callOff({ quantityBasis: 'wet_product' })
    );
    expect(ok.isError, ok.text).toBe(false);
    expect(ok.data).toMatchObject({ quantityBasis: 'wet_product', quantityBasisElement: null });
    const bad = await h.callTool(
      token,
      'create_call_off',
      callOff({ quantityBasis: 'contained_metal', quantityBasisElement: 'Cu' })
    );
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/no Cu/);
  });

  it('AC2 get_contract and list_process_objects show the basis of each call-off', async () => {
    await h.callTool(token, 'create_call_off', callOff({ quantityBasis: 'dry_product' }));
    const contract = await h.callTool<{ callOffs: Row[] }>(token, 'get_contract', {
      contract: specimen.contractId,
    });
    // the specimen's own call-off was made before the item had a basis: null
    expect(contract.data.callOffs.map((c) => c.quantityBasis).sort()).toEqual([
      'dry_product',
      null,
    ]);
    const list = await h.callTool<{ items: Row[] }>(token, 'list_process_objects', {
      kind: 'call_offs',
    });
    const dry = list.data.items.find((c) => c.quantityBasis === 'dry_product');
    expect(dry?.quantityBasisElement).toBeNull();
    expect(list.data.items.find((c) => c.id === specimen.callOffId)).toMatchObject({
      quantityBasis: null,
      quantityBasisElement: null,
    });
  });
});
