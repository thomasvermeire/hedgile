/**
 * The provisional_invoice document kind: its fields and reading rules, and that a document titled
 * PROVISIONAL INVOICE is never routed to proforma_invoice. Claude is faked, as in specimens.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { extractionKinds } from './kinds';
import { PROVISIONAL_READING_RULES, serverExtractionKinds } from './kinds.server';
import { compareToReference, fixtureResponse, specimens } from './specimens';
import { claudeExtractor } from './claude.server';
import { normaliseFields } from './kinds.server';
import { parseChargeMoneyLines, parseMetalLines } from './invoice-draft-money';
import { confirmBody, prefillFor } from './confirm-form';

const HEADER_FIELDS = [
  'invoiceNumber',
  'invoiceDate',
  'dueDate',
  'pricingMonth',
  'seller',
  'billTo',
  'attention',
  'material',
  'countryOfOrigin',
  'incoterm',
  'contractNumber',
  'contractNumberLabel',
  'currency',
  'paymentReference',
];

describe('the provisional_invoice kind', () => {
  it('AC1 has every header field, in the browser and server kinds, with reading instructions', () => {
    const kind = serverExtractionKinds.provisional_invoice!;
    // the header fields come first; later blocks (weights, prices) follow them
    expect(
      Object.keys(extractionKinds.provisional_invoice!.fields).slice(0, HEADER_FIELDS.length)
    ).toEqual(HEADER_FIELDS);
    expect(Object.keys(kind.schema.shape).slice(0, HEADER_FIELDS.length)).toEqual(HEADER_FIELDS);
    expect(kind.instructions).toContain('PROVISIONAL INVOICE');
    expect(kind.instructions).toContain('YYYY-MM-DD');
    expect(kind.instructions).toContain('contractNumberLabel');
    expect(kind.instructions).toContain(PROVISIONAL_READING_RULES);
  });

  it('AC4 GLN-PI-2018-0412 is drafted as provisional_invoice with its dates, pricing month and incoterm (modelled on the description, no real PDF in the repo)', async () => {
    const s = specimens.find((x) => x.kindId === 'provisional_invoice')!;
    const kind = serverExtractionKinds[s.kindId]!;
    const answer = fixtureResponse(s.kindId);
    const extractor = claudeExtractor({
      config: { ANTHROPIC_API_KEY: 'sk-test', LAIMON_MODEL: 'claude-opus-5-5' },
      fetch: async () =>
        new Response(
          JSON.stringify({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5-5',
            content: [{ type: 'text', text: JSON.stringify(answer) }],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        ),
    });
    const pdf = new TextEncoder().encode('%PDF-1.7\nspecimen').buffer as ArrayBuffer;
    const { fields } = await extractor.extract(kind, pdf);
    expect(compareToReference(fields, s.reference)).toEqual([]);
    expect(fields.invoiceDate?.value).toBe('2018-12-20');
    expect(fields.dueDate?.value).toBe('2018-12-25');
    expect(fields.pricingMonth?.value).toBe('2018-12');
    expect(fields.incoterm?.value).toBe('FOB Port of Prony Bay, New Caledonia');
    // AC4 the money blocks, exactly as printed on the specimen
    expect(parseMetalLines(fields.metalLines?.value).lines).toEqual([
      {
        metal: 'Ni',
        priceUnit: '$/MT',
        unitPrice: '8015.00000',
        payablePct: '70.00',
        payableAmount: '2062642.65',
      },
      {
        metal: 'Co',
        priceUnit: '$/lb',
        unitPrice: '13.83458',
        payablePct: '46.00',
        payableAmount: '333203.49',
      },
    ]);
    expect(parseChargeMoneyLines(fields.chargeLines?.value).lines).toEqual([
      {
        name: 'Shipping & Handling',
        unitBasis: '$/WMT',
        rate: '80.00000',
        amount: '-146149.76',
        onFinal: false,
      },
      {
        name: 'Treatment Charge',
        unitBasis: '$/WMT',
        rate: '35.00000',
        amount: '-63940.52',
        onFinal: false,
      },
      { name: 'Delivery costs', unitBasis: '', rate: '', amount: '', onFinal: true },
    ]);
    expect(fields.totalValue?.value).toBe('2185755.86');
    expect(fields.provisionalPct?.value).toBe('90');
    expect(fields.provisionalAmountDue?.value).toBe('1967180.27');
    // an attention nobody printed stays empty
    expect(fields.attention?.value).toBeNull();
    // the confirm form starts from what was read
    expect(prefillFor('provisional_invoice', fields)).toMatchObject({
      externalNumber: 'GLN-PI-2018-0412',
      invoiceDate: '2018-12-20',
      currency: 'USD',
    });
    const body = confirmBody(
      'provisional_invoice',
      new FormData() as unknown as Parameters<typeof confirmBody>[1]
    );
    expect(body.ok).toBe(true);
  });

  it('AC2 a wrong date is reported by the comparison', () => {
    const s = specimens.find((x) => x.kindId === 'provisional_invoice')!;
    const fields = normaliseFields(
      extractionKinds.provisional_invoice!,
      fixtureResponse('provisional_invoice')
    );
    fields.dueDate = { value: '2018-12-26', confidence: 0.9, evidence: null };
    expect(compareToReference(fields, s.reference)[0]).toContain('dueDate');
  });

  it('AC4 a document titled PROVISIONAL INVOICE is routed to provisional_invoice, proforma_invoice stays for real proformas', () => {
    const provisional = serverExtractionKinds.provisional_invoice!.instructions;
    const proforma = serverExtractionKinds.proforma_invoice!.instructions;
    expect(provisional).toMatch(
      /titled PROVISIONAL INVOICE is a provisional_invoice, never a proforma_invoice/
    );
    expect(proforma).toMatch(/only for a document titled PROFORMA INVOICE/);
    expect(proforma).toMatch(/titled PROVISIONAL INVOICE is a provisional_invoice/);
    expect(serverExtractionKinds.proforma_invoice).toBeDefined();
    expect(Object.keys(extractionKinds.proforma_invoice!.fields)).toContain('advancePercent');
  });
});
