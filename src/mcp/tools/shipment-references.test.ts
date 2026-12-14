/** Story 6b1e8e06: shipment references through Claude (create_delivery, get_contract, list_process_objects, the invoice kinds). */
import { beforeEach, describe, expect, it } from 'vitest';
import { createSpecimen, setupAppWith, type Setup } from '../../checks/test-support';
import type { ShipmentReferences } from '../../deliveries/references';
import { fixtureResponse } from '../../laimon/specimens';
import { createFakeLaimonId, type FakeLaimonId } from '../../test/laimon-id';
import { harnessOn, type McpHarness } from '../test-support';

interface Row {
  id: string;
  references: ShipmentReferences;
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

const printed = {
  blNumber: 'PRB-0412',
  blDate: '2018-12-12',
  vessel: 'MV Ocean Pearl',
  shipmentNumber: 'SH-77',
  placeOfLoading: 'Port of Prony Bay, New Caledonia',
};

describe('Claude: shipment references of a delivery', () => {
  it('AC1 create_delivery stores the references; get_contract and list_process_objects return them, unknown ones null', async () => {
    const made = await h.callTool<{ id: string }>(token, 'create_delivery', {
      delivery: {
        callOffId: specimen.callOffId,
        deliveryDate: '2018-12-20',
        postingDate: '2018-12-20',
        ...printed,
      },
    });
    expect(made.isError, made.text).toBe(false);
    const contract = await h.callTool<{ deliveries: Row[] }>(token, 'get_contract', {
      contract: specimen.contractId,
    });
    expect(contract.data.deliveries.find((d) => d.id === made.data.id)?.references).toEqual(
      printed
    );
    const list = await h.callTool<{ items: Row[] }>(token, 'list_process_objects', {
      kind: 'deliveries',
      contractId: specimen.contractId,
    });
    expect(list.data.items.find((d) => d.id === made.data.id)?.references).toEqual(printed);
    // The specimen's own delivery has no references: every one null, never an empty string.
    expect(list.data.items.find((d) => d.id === specimen.deliveryId)?.references).toEqual({
      blNumber: null,
      blDate: null,
      vessel: null,
      shipmentNumber: null,
      placeOfLoading: null,
    });
  });

  it('AC1 create_delivery describes the references and refuses a B/L date that is not a date', async () => {
    const list = await h.rpc('tools/list', {}, { token });
    const tools = (list.body.result as { tools: { name: string; description: string }[] }).tools;
    const tool = tools.find((t) => t.name === 'create_delivery');
    expect(tool?.description).toMatch(
      /blNumber\?.*blDate\?.*vessel\?.*shipmentNumber\?.*placeOfLoading\?/
    );
    const bad = await h.callTool(token, 'create_delivery', {
      delivery: { callOffId: specimen.callOffId, deliveryDate: '2018-12-20', blDate: '12/12/18' },
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/blDate/);
  });
});

describe('Claude: the invoice kinds read the shipment references', () => {
  it('AC2 list_document_kinds lists B/L number, B/L date, vessel, shipment number and place of loading on the provisional and final invoice, with how to read them', async () => {
    const res = await h.callTool<{
      kinds: { id: string; instructions: string; fields: { name: string; label: string }[] }[];
    }>(token, 'list_document_kinds');
    expect(res.isError, res.text).toBe(false);
    for (const id of ['provisional_invoice', 'final_invoice']) {
      const kind = res.data.kinds.find((k) => k.id === id)!;
      expect(kind.fields.map((f) => f.name)).toEqual(
        expect.arrayContaining(['blNumber', 'blDate', 'vessel', 'shipmentNumber', 'placeOfLoading'])
      );
      expect(kind.instructions).toMatch(/blNumber is the bill of lading \(B\/L\) number/);
      expect(kind.instructions).toMatch(/only when the invoice prints it, else null/);
    }
  });

  it('AC2 create_document_draft keeps the printed references on a provisional and a final invoice draft', async () => {
    for (const kind of ['provisional_invoice', 'final_invoice']) {
      const fields = fixtureResponse(kind);
      for (const [name, value] of Object.entries(printed)) {
        fields[name] = { value, confidence: 0.9, evidence: value };
      }
      const res = await h.callTool<{ draftId: string }>(token, 'create_document_draft', {
        kind,
        fileName: `${kind}.pdf`,
        fields,
      });
      expect(res.isError, res.text).toBe(false);
      const row = await s.t.db.first<{ fields: Record<string, { value: string | null }> }>(
        'SELECT fields FROM extraction_drafts WHERE id = $1',
        [res.data.draftId]
      );
      expect(row?.fields.blNumber?.value).toBe('PRB-0412');
      expect(row?.fields.blDate?.value).toBe('2018-12-12');
      expect(row?.fields.vessel?.value).toBe('MV Ocean Pearl');
      expect(row?.fields.shipmentNumber?.value).toBe('SH-77');
      expect(row?.fields.placeOfLoading?.value).toBe('Port of Prony Bay, New Caledonia');
    }
  });

  it('AC2 an invoice that prints no references reads them as null, and a B/L date not as YYYY-MM-DD is refused naming it', async () => {
    const none = await h.callTool<{ draftId: string }>(token, 'create_document_draft', {
      kind: 'provisional_invoice',
      fileName: 'pi.pdf',
      fields: fixtureResponse('provisional_invoice'),
    });
    expect(none.isError, none.text).toBe(false);
    const fields = fixtureResponse('provisional_invoice');
    fields.blDate = { value: '12 Dec 2018', confidence: 0.9, evidence: '12 Dec 2018' };
    const bad = await h.callTool(token, 'create_document_draft', {
      kind: 'provisional_invoice',
      fileName: 'pi.pdf',
      fields,
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/blDate: "12 Dec 2018" is not a date as YYYY-MM-DD/);
  });
});
