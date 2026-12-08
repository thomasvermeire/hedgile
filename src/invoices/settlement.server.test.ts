import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getProvenance } from '../provenance/provenance.server';
import { fixtures } from '../laimon/specimens';
import { proposeLinks } from '../linking/linking.server';
import { linkingFixture, POSTING, type LinkingFixture } from '../linking/test-support';
import { createInvoice, getInvoice, InvoiceInputError } from './invoices.server';

/** A figure as printed on a specimen ("3,084,961.91"). */
const printed = (kind: string, field: string): string =>
  (fixtures[kind]?.[field] ?? '').replace(/,/g, '');

describe('a final invoice settles the provisional invoice it names', () => {
  let f: LinkingFixture;
  beforeEach(async () => {
    f = await linkingFixture();
  });
  afterEach(async () => {
    await f.db.close();
  });

  /**
   * One metal line that carries the whole printed total (1000 kg of dry weight, 100 % assay and payable,
   * priced per mt), no charges and no fixed costs: the app's total is then exactly the printed one.
   */
  function invoice(
    kind: 'provisional' | 'final',
    total: string,
    overrides: Record<string, unknown> = {}
  ) {
    return {
      contractId: f.contractId,
      deliveryId: f.deliveryId,
      kind,
      invoiceDate: '2019-07-08',
      nww: '2000',
      ndw: '1000',
      lines: [{ element: 'Ni', assayPct: '100', payablePct: '100', metalPrice: total }],
      charges: [],
      fixedCosts: '0',
      freightReimbursement: '0',
      ...overrides,
    };
  }
  const provisional = (overrides: Record<string, unknown> = {}) =>
    createInvoice(
      f.tenant,
      invoice('provisional', printed('proforma_invoice', 'totalAmount'), {
        externalNumber: 'GLN-PI-2018-0412',
        invoiceDate: '2018-12-20',
        ...overrides,
      }),
      POSTING
    );

  it('AC1 the final invoice is tied to GLN-PI-2018-0412 so the provisional payment is deducted', async () => {
    const pi = await provisional();
    const fi = await createInvoice(
      f.tenant,
      invoice('final', printed('final_invoice', 'totalAmount'), {
        externalNumber: 'GLN-FI-2019-0187',
        settlesInvoiceId: pi,
      }),
      POSTING
    );
    const final = await getInvoice(f.tenant, fi);
    expect(final).toMatchObject({
      kind: 'final',
      settlesInvoiceId: pi,
      externalNumber: 'GLN-FI-2019-0187',
    });
    expect(final?.provisionalPaid).toBe('1967180.27');
    const why = await getProvenance(f.tenant, 'invoice', fi, 'amountDue');
    expect(why?.latest.inputs?.map((i) => i.name)).toContain(
      'provisional invoice paid (GLN-PI-2018-0412)'
    );
  });

  it('AC1 only that provisional invoice is deducted, not the others of the delivery', async () => {
    const pi = await provisional();
    await provisional({ externalNumber: 'GLN-PI-2018-0500' });
    const fi = await createInvoice(
      f.tenant,
      invoice('final', printed('final_invoice', 'totalAmount'), { settlesInvoiceId: pi }),
      POSTING
    );
    expect((await getInvoice(f.tenant, fi))?.provisionalPaid).toBe('1967180.27');
    // Untied, a final invoice still deducts every provisional invoice of its delivery
    const untied = await createInvoice(
      f.tenant,
      invoice('final', printed('final_invoice', 'totalAmount')),
      POSTING
    );
    expect((await getInvoice(f.tenant, untied))?.provisionalPaid).toBe('3934360.54');
  });

  it('AC1 refuses a provisional invoice that is settled already, not provisional, not of this contract or not given to a final invoice', async () => {
    const pi = await provisional();
    const body = (settlesInvoiceId: string | null, kind: 'final' | 'provisional' = 'final') =>
      invoice(kind, '100', { settlesInvoiceId });
    await createInvoice(f.tenant, body(pi), POSTING);
    await expect(createInvoice(f.tenant, body(pi), POSTING)).rejects.toThrow(/already settled by/);
    await expect(createInvoice(f.tenant, body('inv_nope'), POSTING)).rejects.toBeInstanceOf(
      InvoiceInputError
    );
    await expect(createInvoice(f.tenant, body(pi, 'provisional'), POSTING)).rejects.toThrow();
    const another = await provisional({ externalNumber: 'GLN-PI-2018-0600' });
    const final = await createInvoice(f.tenant, body(another), POSTING);
    await expect(createInvoice(f.tenant, body(final), POSTING)).rejects.toThrow(
      /settles a provisional invoice/
    );
    // An invoice of another contract
    const { createContract } = await import('../contracts/contracts.server');
    const { sampleContract } = await import('../contracts/test-support');
    const otherContract = await createContract(f.tenant, sampleContract(), POSTING);
    await expect(
      createInvoice(
        f.tenant,
        { ...body(another), contractId: otherContract, deliveryId: null },
        POSTING
      )
    ).rejects.toThrow(/provisional invoice of this contract/);
    // Another organisation cannot tie to it
    await expect(createInvoice(f.rival, body(another), POSTING)).rejects.toBeInstanceOf(
      InvoiceInputError
    );
  });

  it('AC2 total 3,084,961.91 less the provisional gives 1,117,781.64 USD due, matching the PDF', async () => {
    const pi = await provisional();
    expect((await getInvoice(f.tenant, pi))?.amountDue).toBe(
      printed('proforma_invoice', 'amountDue')
    );
    const fi = await createInvoice(
      f.tenant,
      invoice('final', printed('final_invoice', 'totalAmount'), { settlesInvoiceId: pi }),
      POSTING
    );
    const final = await getInvoice(f.tenant, fi);
    expect(final).toMatchObject({
      total: '3084961.91',
      provisionalPaid: '1967180.27',
      amountDue: '1117781.64',
      currency: 'USD',
    });
    expect(final?.total).toBe(printed('final_invoice', 'totalAmount'));
    expect(final?.amountDue).toBe(printed('final_invoice', 'amountDue'));
  });

  it('AC3 is also linked to the contract and delivery, via the references on the invoice', async () => {
    const pi = await provisional();
    const result = await proposeLinks(f.tenant, {
      kind: 'final_invoice',
      partnerName: 'Glencore International AG',
      contractReference: 'P118317',
      settlesReference: 'GLN-PI-2018-0412',
    });
    expect(result.status).toBe('proposed');
    if (result.status !== 'proposed') return;
    expect(result.contract.id).toBe(f.contractId);
    expect(result.delivery?.id).toBe(f.deliveryId);
    expect(result.settles?.id).toBe(pi);
    expect(result.reasons.join(' ')).toContain('GLN-PI-2018-0412');
    const fi = await createInvoice(
      f.tenant,
      invoice('final', printed('final_invoice', 'totalAmount'), {
        contractId: result.contract.id,
        deliveryId: result.delivery?.id,
        settlesInvoiceId: result.settles?.id,
      }),
      POSTING
    );
    expect(await getInvoice(f.tenant, fi)).toMatchObject({
      contractId: f.contractId,
      deliveryId: f.deliveryId,
      settlesInvoiceId: pi,
    });
    // A tied invoice takes its delivery from the provisional invoice when none is given
    const second = await provisional({ externalNumber: 'GLN-PI-2018-0700' });
    const adopted = await createInvoice(
      f.tenant,
      invoice('final', '100', { deliveryId: null, settlesInvoiceId: second }),
      POSTING
    );
    expect((await getInvoice(f.tenant, adopted))?.deliveryId).toBe(f.deliveryId);
  });

  it('AC3 asks which provisional invoice when the final invoice names none that fits', async () => {
    const pi = await provisional();
    const other = await provisional({ externalNumber: 'GLN-PI-2018-0500' });
    for (const settlesReference of [null, 'GLN-PI-2018-9999']) {
      const result = await proposeLinks(f.tenant, {
        kind: 'final_invoice',
        contractReference: 'P118317',
        settlesReference,
      });
      expect(result.status).toBe('ask');
      if (result.status !== 'ask') return;
      expect(result.asking).toBe('provisional_invoice');
      expect(result.contract?.id).toBe(f.contractId);
      expect(result.openProvisionalInvoices.map((i) => i.id).sort()).toEqual([pi, other].sort());
    }
    const answered = await proposeLinks(f.tenant, {
      kind: 'final_invoice',
      contractReference: 'P118317',
      settlesInvoiceId: other,
    });
    expect(answered.status === 'proposed' && answered.settles?.id).toBe(other);
  });

  it('AC3 a provisional invoice that is settled is no longer offered', async () => {
    const pi = await provisional();
    await createInvoice(f.tenant, invoice('final', '100', { settlesInvoiceId: pi }), POSTING);
    const result = await proposeLinks(f.tenant, {
      kind: 'final_invoice',
      contractReference: 'P118317',
      settlesReference: 'GLN-PI-2018-0412',
    });
    // The delivery is invoiced finally: nothing open is left to link
    expect(result.status).toBe('ask');
  });
});
