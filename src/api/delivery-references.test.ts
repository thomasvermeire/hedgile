/** Story 6b1e8e06: the shipment references of a delivery through the deliveries API. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ContractDetail } from '../contracts/contracts';
import { createSampleContract, json, setupApp, type Setup } from '../contracts/test-support';
import type { Delivery } from '../deliveries/deliveries';
import { call, seedOrgWithUser, signedInCookie } from '../test/context';
import type { TestDb } from '../test/db';

describe('shipment references on the delivery (API)', () => {
  let s: Setup;
  let callOffId: string;

  const send = (method: 'POST' | 'PUT', path: string, body: unknown, cookie = s.cookie) =>
    call(s.t.app, s.t.env, method, path, { cookie, body });
  const get = (path: string, cookie = s.cookie) => call(s.t.app, s.t.env, 'GET', path, { cookie });

  beforeEach(async () => {
    s = await setupApp();
    const contractId = await createSampleContract(s);
    const contract = await json<ContractDetail>(await get(`/api/contracts/${contractId}`));
    const res = await send('POST', '/api/call-offs', {
      contractId,
      itemId: contract.items[0]?.id ?? '',
      quantity: '2000',
      unit: 'mt',
      callOffDate: '2019-02-01',
    });
    callOffId = (await json<{ id: string }>(res)).id;
  });

  async function newDelivery(extra: Record<string, unknown> = {}): Promise<string> {
    const res = await send('POST', '/api/deliveries', {
      callOffId,
      deliveryDate: '2019-03-01',
      ...extra,
    });
    expect(res.status, await res.clone().text()).toBe(201);
    return (await json<{ id: string }>(res)).id;
  }

  it('AC1 a delivery stores its B/L number, B/L date, vessel, shipment number and place of loading; unknown ones are null', async () => {
    const id = await newDelivery({
      blNumber: 'PRB-0412',
      blDate: '2018-12-12',
      vessel: 'MV Ocean Pearl',
      shipmentNumber: 'SH-77',
      placeOfLoading: 'Port of Prony Bay, New Caledonia',
    });
    const one = await json<Delivery>(await get(`/api/deliveries/${id}`));
    expect(one.references).toEqual({
      blNumber: 'PRB-0412',
      blDate: '2018-12-12',
      vessel: 'MV Ocean Pearl',
      shipmentNumber: 'SH-77',
      placeOfLoading: 'Port of Prony Bay, New Caledonia',
    });
    const bare = await newDelivery();
    const { deliveries } = await json<{ deliveries: Delivery[] }>(await get('/api/deliveries'));
    expect(deliveries.find((d) => d.id === bare)?.references).toEqual({
      blNumber: null,
      blDate: null,
      vessel: null,
      shipmentNumber: null,
      placeOfLoading: null,
    });
  });

  it('AC1 the delivery page saves the references: a field sent empty becomes null, the change is audited with before and after', async () => {
    const id = await newDelivery({ blNumber: 'PRB-0412', vessel: 'MV Ocean Pearl' });
    const res = await send('PUT', `/api/deliveries/${id}/references`, {
      blNumber: 'PRB-0412',
      blDate: '2018-12-12',
      vessel: '',
      shipmentNumber: 'SH-77',
      placeOfLoading: '',
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const one = await json<Delivery>(await get(`/api/deliveries/${id}`));
    expect(one.references).toEqual({
      blNumber: 'PRB-0412',
      blDate: '2018-12-12',
      vessel: null,
      shipmentNumber: 'SH-77',
      placeOfLoading: null,
    });
    const audit = await s.t.db.first<{ details: { changed: string[]; before: unknown } }>(
      `SELECT details FROM audit_log WHERE action = 'delivery.references_changed' AND object_id = $1`,
      [id]
    );
    expect(audit?.details.changed).toEqual(['blDate', 'vessel', 'shipmentNumber']);
    expect(audit?.details.before).toMatchObject({ vessel: 'MV Ocean Pearl', blDate: null });
  });

  it('AC1 a B/L date that is not a date is refused with a 400 on blDate', async () => {
    const bad = await send('POST', '/api/deliveries', {
      callOffId,
      deliveryDate: '2019-03-01',
      blDate: '12/12/2018',
    });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toMatch(/blDate/);
    const id = await newDelivery();
    const put = await send('PUT', `/api/deliveries/${id}/references`, { blDate: 'soon' });
    expect(put.status).toBe(400);
  });

  it("AC1 another organisation cannot read or change a delivery's references", async () => {
    const id = await newDelivery({ blNumber: 'PRB-0412' });
    await seedOrgWithUser(s.t.db as TestDb, {
      orgId: 'org_rival',
      orgName: 'Rival',
      userId: 'u_rival',
      email: 'r@x.test',
      role: 'admin',
    });
    const rival = await signedInCookie(s.t.env, 'u_rival', 'org_rival');
    expect((await get(`/api/deliveries/${id}`, rival)).status).toBe(404);
    const put = await send('PUT', `/api/deliveries/${id}/references`, { blNumber: 'X' }, rival);
    expect(put.status).toBe(400);
    const one = await json<Delivery>(await get(`/api/deliveries/${id}`));
    expect(one.references.blNumber).toBe('PRB-0412');
  });
});
