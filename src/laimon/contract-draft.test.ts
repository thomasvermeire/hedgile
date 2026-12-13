import { describe, expect, it } from 'vitest';
import { claudeExtractor } from './claude.server';
import { confirmBody, formErrors, prefillFor } from './confirm-form';
import {
  chargeCodes,
  contractDraftProblems,
  formatAnalysisLines,
  formatChargeLines,
  formatPricingLines,
  metalsWithoutFinal,
  parseAnalysisLines,
  parseChargeLines,
  parsePricingLines,
} from './contract-draft';
import { serverExtractionKinds } from './kinds.server';
import { compareToReference, fixtureResponse, specimens } from './specimens';

describe('the lines of a contract draft', () => {
  it('AC1: charge, pricing and analysis lines are read and written back unchanged', () => {
    const charges = 'Shipping and handling | -80 | WMT | USD\nTreatment | -35 | WMT | USD';
    expect(formatChargeLines(parseChargeLines(charges).lines)).toBe(charges);
    const pricing =
      'LME Nickel Cash Settlement | final | 70 | first_n_business_days | 10 | 1 |\nMB Cobalt | provisional | 46 | month_average |  | 0 | holding_title_certificate';
    expect(parsePricingLines(pricing).unreadable).toEqual([]);
    expect(formatPricingLines(parsePricingLines(pricing).lines)).toBe(pricing);
    const analysis = 'Ni | 38 | 42\nmoisture | | 50';
    expect(formatAnalysisLines(parseAnalysisLines(analysis).lines)).toBe(
      'Ni | 38 | 42\nH2O |  | 50'
    );
    expect(parseAnalysisLines(analysis).lines).toEqual([
      { element: 'Ni', min: '38', max: '42', value: '' },
      { element: 'H2O', min: '', max: '50', value: '' },
    ]);
  });

  it('AC1: a line that cannot be read is named with its number and the reason', () => {
    expect(parseChargeLines('Freight | lots').unreadable[0]).toMatch(/Charge line 1.*not a number/);
    const pricing = parsePricingLines(
      'LME Nickel | final | 70 | first_n_business_days | | 1 |\nLME Nickel | sometimes | 70 | spot'
    );
    expect(pricing.lines).toHaveLength(0);
    expect(pricing.unreadable[0]).toMatch(/needs n days/);
    expect(pricing.unreadable[1]).toMatch(/Pricing line 2.*not final or provisional/);
    expect(parseAnalysisLines('Ni | 50 | 40').unreadable[0]).toMatch(/minimum is above/);
  });

  it('AC1 a month average of a named month keeps month_average and the month (M+ moves the month)', () => {
    // Bug 6b1f1136: "month_average |  |  | 2019-04" (the fixed calendar month reading rule) was read as
    // fixed_month. The calculation stays month_average; the month is the month part, M+ is added to it.
    const read = parsePricingLines(
      'Metal Bulletin Low Grade Low (MBLL) | final | 46 | month_average |  |  | 2019-04\n' +
        'LME Nickel Cash Settlement | final | 70 | month_average |  | 1 | 2018-12'
    );
    expect(read.unreadable).toEqual([]);
    expect(read.lines.map((l) => [l.qpRule, l.qpOffset, l.qpMonth, l.qpEvent])).toEqual([
      ['month_average', '', '2019-04', ''],
      ['month_average', '', '2019-01', ''],
    ]);
    // written back as it was read (the M+ is in the month now)
    expect(formatPricingLines(read.lines)).toBe(
      'Metal Bulletin Low Grade Low (MBLL) | final | 46 | month_average |  |  | 2019-04\n' +
        'LME Nickel Cash Settlement | final | 70 | month_average |  |  | 2019-01'
    );
  });

  it('AC2 fixed_month is read only when the draft line says fixed_month', () => {
    const read = parsePricingLines(
      'Metal Bulletin Low Grade Low (MBLL) | final | 46 | fixed_month |  |  | 2019-04\n' +
        'Metal Bulletin Low Grade Low (MBLL) | provisional | 46 | month_average |  |  | 2019-04\n' +
        'LME Nickel Cash Settlement | final | 70 | month_average |  | 1 | holding_title_certificate'
    );
    expect(read.unreadable).toEqual([]);
    expect(read.lines.map((l) => l.qpRule)).toEqual([
      'fixed_month',
      'month_average',
      'month_average',
    ]);
    expect(read.lines[2]).toMatchObject({
      qpOffset: '1',
      qpMonth: '',
      qpEvent: 'holding_title_certificate',
    });
  });

  it('AC1 the confirm body of a month average of a named month carries month_average and the month', () => {
    const [line] = parsePricingLines(
      'Metal Bulletin Low Grade Low (MBLL) | final | 46 | month_average |  |  | 2019-04'
    ).lines;
    const form = new FormData();
    form.set('partnerId', 'bp_glencore');
    form.set('pricing.0.metalReferenceId', 'ref_mb_co_mbll');
    form.set('pricing.0.metal', 'Cobalt');
    for (const field of [
      'kind',
      'payablePct',
      'qpRule',
      'qpN',
      'qpOffset',
      'qpMonth',
      'qpEvent',
    ] as const) {
      form.set(`pricing.0.${field}`, line?.[field] ?? '');
    }
    const built = confirmBody('purchase_contract', form);
    expect(built).toMatchObject({
      ok: true,
      body: {
        items: [{ pricing: [{ kind: 'final', qpRule: 'month_average', qpMonth: '2019-04' }] }],
      },
    });
  });

  it('a first-n-business-days QP on a month is refused: the contract cannot keep that month', () => {
    const read = parsePricingLines(
      'LME Nickel Cash Settlement | provisional | 70 | first_n_business_days | 10 | 0 | 2018-12'
    );
    expect(read.lines).toHaveLength(0);
    expect(read.unreadable[0]).toMatch(
      /Pricing line 1.*holding_title_certificate.*expectedDeliveryMonth/
    );
  });

  it('AC1: plain fields are checked only when they hold a value', () => {
    expect(contractDraftProblems(() => null)).toEqual([]);
    const bad: Record<string, string> = {
      startDate: '18/11/2018',
      quantityBasis: 'heavy',
      paymentDaysFinal: 'thirty',
    };
    const problems = contractDraftProblems((n) => bad[n]).join('\n');
    expect(problems).toMatch(/startDate/);
    expect(problems).toMatch(/quantityBasis/);
    expect(problems).toMatch(/paymentDaysFinal/);
  });

  it('AC1: charge codes are short and unique', () => {
    expect(chargeCodes(['Shipping and handling', 'Treatment', 'Treatment'])).toEqual([
      'SH',
      'TREATMEN',
      'TREATMEN2',
    ]);
  });

  it('AC2: each metal needs a final line, a provisional one is optional', () => {
    expect(
      metalsWithoutFinal([
        { metal: 'Nickel', kind: 'final' },
        { metal: 'Nickel', kind: 'provisional' },
        { metal: 'Cobalt', kind: 'provisional' },
        { metal: '', kind: 'final' },
      ])
    ).toEqual(['Cobalt']);
    const form = new FormData();
    form.set('partnerId', 'bp_glencore');
    form.set('pricing.0.metalReferenceId', 'ref_a');
    form.set('pricing.0.metal', 'Nickel');
    form.set('pricing.0.kind', 'provisional');
    form.set('pricing.0.payablePct', '70');
    const built = confirmBody('purchase_contract', form);
    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.errors.pricing).toMatch(/Missing for: Nickel/);
  });

  it('AC3: the form body carries every contract value, charge, pricing and analysis row', () => {
    const form = new FormData();
    const entries: Record<string, string> = {
      partnerId: 'bp_glencore',
      ourReference: 'P118317',
      externalNumber: '54917731',
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      deliveryDate: '2018-12-15',
      expectedDeliveryMonth: '2018-12',
      expectedShipmentMonth: '2018-11',
      currency: 'USD',
      provisionalPct: '90',
      paymentDaysProvisional: '5',
      paymentDaysFinal: '30',
      postingDate: '2018-11-18',
      materialId: 'mat_m0001',
      quantity: '355',
      unit: 'mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '20',
      toleranceOption: 'buyer',
      'charge.0.name': 'Treatment',
      'charge.0.unitCost': '-35',
      'charge.0.unitBasis': 'WMT',
      'charge.0.currency': 'USD',
      'pricing.0.metalReferenceId': 'ref_a',
      'pricing.0.kind': 'final',
      'pricing.0.payablePct': '70',
      'pricing.0.qpRule': 'month_average',
      'pricing.0.qpOffset': '1',
      'pricing.0.qpEvent': 'holding_title_certificate',
      'analysis.1.element': 'H2O',
      'analysis.1.max': '50',
    };
    for (const [k, v] of Object.entries(entries)) form.set(k, v);
    const built = confirmBody('purchase_contract', form);
    expect(built).toMatchObject({
      ok: true,
      body: {
        ourReference: 'P118317',
        externalNumber: '54917731',
        expectedShipmentMonth: '2018-11',
        paymentDaysFinal: '30',
        charges: [{ name: 'Treatment', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' }],
        analysis: [{ element: 'H2O', min: '', max: '50' }],
        items: [
          {
            quantityBasis: 'contained_metal',
            quantityBasisElement: 'Ni',
            toleranceOption: 'buyer',
            pricing: [
              {
                kind: 'final',
                qpRule: 'month_average',
                qpOffset: 1,
                qpEvent: 'holding_title_certificate',
              },
            ],
          },
        ],
      },
    });
    // a server error on the Nth sent row goes back to the row the user typed in
    expect(
      formErrors('purchase_contract', form, { 'analysis.0.max': 'x', 'charges.0.unitCost': 'y' })
    ).toEqual({ 'analysis.1.max': 'x', 'charges.0.unitCost': 'y' });
  });

  it('AC4: the Glencore specimen starts the form with the contract terms the owner gave', () => {
    const start = prefillFor('purchase_contract', fixtureResponse('purchase_contract'));
    expect(start).toMatchObject({
      ourReference: 'P118317',
      externalNumber: '54917731',
      startDate: '2018-11-18',
      endDate: '2019-04-30',
      deliveryDate: '2018-12-15',
      quantity: '355',
      unit: 'mt',
      quantityBasis: 'contained_metal',
      quantityBasisElement: 'Ni',
      tolerancePct: '20',
      provisionalPct: '90',
    });
  });

  it('AC4: a delivery month only gives the 15th as the delivery date', () => {
    const fields = fixtureResponse('purchase_contract');
    fields.deliveryDate = { value: null, confidence: 0, evidence: null };
    fields.deliveryPeriod = { value: 'December 2018', confidence: 1, evidence: null };
    expect(prefillFor('purchase_contract', fields).deliveryDate).toBe('2018-12-15');
  });
});

describe('drafting the Glencore specimen', () => {
  it('AC4: start 18/11/2018, end 30/04/2019, delivery 15/12/2018, 355 mt contained Ni, 20% tolerance, 90% provisional, charges -80 and -35 USD/WMT, four pricing lines', async () => {
    const specimen = specimens.find((s) => s.id === 'Contract P118317')!;
    const kind = serverExtractionKinds.purchase_contract!;
    const extractor = claudeExtractor({
      config: { ANTHROPIC_API_KEY: 'sk-test', LAIMON_MODEL: 'claude-opus-5-5' },
      fetch: async () =>
        new Response(
          JSON.stringify({
            id: 'msg_1',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5-5',
            content: [{ type: 'text', text: JSON.stringify(fixtureResponse(kind.id)) }],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        ),
    });
    const { fields } = await extractor.extract(
      kind,
      new TextEncoder().encode('%PDF-1.7\nspecimen').buffer as ArrayBuffer
    );
    expect(compareToReference(fields, specimen.reference)).toEqual([]);
    expect(fields.startDate?.value).toBe('2018-11-18');
    expect(fields.endDate?.value).toBe('2019-04-30');
    expect(fields.deliveryDate?.value).toBe('2018-12-15');
    expect(fields.quantity?.value).toBe('355 mt');
    expect(fields.quantityBasis?.value).toBe('contained_metal');
    expect(fields.quantityBasisElement?.value).toBe('Ni');
    expect(fields.tolerancePct?.value).toBe('20');
    expect(fields.provisionalPct?.value).toBe('90');
    expect(parseChargeLines(fields.charges?.value).lines).toEqual([
      { name: 'Shipping and handling', unitCost: '-80', unitBasis: 'WMT', currency: 'USD' },
      { name: 'Treatment', unitCost: '-35', unitBasis: 'WMT', currency: 'USD' },
    ]);
    const pricing = parsePricingLines(fields.pricingLines?.value);
    expect(pricing.unreadable).toEqual([]);
    expect(pricing.lines.map((l) => `${l.reference.split(' ')[0]} ${l.kind}`)).toEqual([
      'LME provisional',
      'LME final',
      'Metal provisional',
      'Metal final',
    ]);
    expect(contractDraftProblems((n) => fields[n]?.value)).toEqual([]);
  });
});

describe('contractualAnalysis with a value (AC2)', () => {
  it('AC2: the fourth part is the value, optional, and older three-part lines still read', () => {
    const parsed = parseAnalysisLines('Ni | 38 | 42 | 40\nH2O | | 50\nAs | | 0.5 | \nCo | | | 3.5');
    expect(parsed.unreadable).toEqual([]);
    expect(parsed.lines).toEqual([
      { element: 'Ni', min: '38', max: '42', value: '40' },
      { element: 'H2O', min: '', max: '50', value: '' },
      { element: 'As', min: '', max: '0.5', value: '' },
      { element: 'Co', min: '', max: '', value: '3.5' },
    ]);
    expect(formatAnalysisLines(parsed.lines)).toBe(
      'Ni | 38 | 42 | 40\nH2O |  | 50\nAs |  | 0.5\nCo |  |  | 3.5'
    );
  });

  it('AC2: a value outside 0-100, a fifth part or a line with nothing is named', () => {
    expect(parseAnalysisLines('Ni | 38 | 42 | 140').unreadable).toHaveLength(1);
    expect(parseAnalysisLines('Ni | 38 | 42 | 40 | 1').unreadable).toHaveLength(1);
    expect(parseAnalysisLines('Ni | | |').unreadable).toHaveLength(1);
  });
});
