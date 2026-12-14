import { describe, expect, it } from 'vitest';
import type { Charge } from '../contracts/contracts';
import type { PrintedInvoice } from '../invoices/invoices';
import {
  contractChargeFor,
  normalisePlace,
  splitPrintedIncoterm,
  termsMatch,
  type TermsInput,
  type TermsPricingLine,
} from './terms-match';

/** GLN-PI-2018-0412 as printed (story 6b1d7e71). */
const printed = (over: Partial<PrintedInvoice> = {}): PrintedInvoice => ({
  pricingMonth: '2018-12',
  seller: 'Glencore International AG',
  billTo: 'Hedgile Limited',
  attention: null,
  material: 'Intermediate Product of Nickel Metallurgy',
  countryOfOrigin: 'New Caledonia',
  incoterm: 'FOB Port of Prony Bay, New Caledonia',
  contractReference: 'P118317',
  contractReferenceLabel: 'SALES CONTRACT NO',
  paymentReference: null,
  totalWmt: '1826.87200',
  moisturePct: '48.00',
  dmt: '949.97344',
  weightLines: [],
  containedMetals: [],
  priceLines: [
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
  ],
  charges: [
    {
      code: 'SH',
      name: 'Shipping & Handling',
      unitBasis: '$/WMT',
      rate: '80.00000',
      amount: '-146149.76',
      onFinal: false,
    },
    {
      code: 'TC',
      name: 'Treatment Charge',
      unitBasis: '$/WMT',
      rate: '35.00000',
      amount: '-63940.52',
      onFinal: false,
    },
  ],
  ...over,
});

const charge = (over: Partial<Charge>): Charge => ({
  code: 'S&H',
  description: 'Shipping and handling',
  amountPerWmt: '80',
  unitBasis: 'wmt',
  direction: 'deduct',
  element: null,
  currency: 'USD',
  ...over,
});

// USD/kg: 8.015 = 8,015 $/MT; 30.5 USD/kg = 13.8346 $/lb
const line = (symbol: string, over: Partial<TermsPricingLine> = {}): TermsPricingLine => ({
  symbol,
  referenceName: symbol === 'Ni' ? 'LME Nickel Cash Settlement' : 'MB Cobalt (MBLL)',
  kind: 'provisional',
  payablePct: symbol === 'Ni' ? '70' : '46',
  qpMonth: '2018-12',
  qpStart: '2018-12-03',
  qpEnd: '2018-12-14',
  qpEstimated: false,
  priceKg: symbol === 'Ni' ? '8.015' : '30.5',
  ...over,
});

const input = (over: Partial<TermsInput> = {}): TermsInput => ({
  kind: 'provisional',
  currency: 'USD',
  invoiceDate: '2018-12-20',
  dueDate: '2018-12-25',
  invoicedPct: '90.00',
  printed: printed(),
  contract: {
    currency: 'USD',
    provisionalPct: '90',
    paymentDaysProvisional: 5,
    paymentDaysFinal: 30,
    incoterm: 'FOB',
    incotermPlace: 'Port of Loading in Prony Bay New Caledonia',
    incotermVersion: '2020',
    originCountry: 'NC',
    charges: [charge({}), charge({ code: 'TC', description: 'Treatment', amountPerWmt: '35' })],
    hasPenaltySchedule: false,
  },
  lines: [line('Ni'), line('Co')],
  penalty: null,
  tolerancePct: 5,
  ...over,
});

const byKey = (m: ReturnType<typeof termsMatch>) =>
  Object.fromEntries(m.rows.map((r) => [r.key, r]));

describe('terms and price match (story 6b1d7e86)', () => {
  it('AC1 compares payable %, unit price, pricing month, charges, provisional %, currency, incoterm rule and place, origin and due date', () => {
    const m = termsMatch(input());
    expect(m.applies).toBe(true);
    expect(m.rows.map((r) => r.key)).toEqual([
      'payable:Ni',
      'payable:Co',
      'price:Ni',
      'price:Co',
      'pricingMonth:Ni',
      'pricingMonth:Co',
      'charge:S&H',
      'chargeBasis:S&H',
      'charge:TC',
      'chargeBasis:TC',
      'provisionalPct',
      'currency',
      'incoterm',
      'incotermPlace',
      'origin',
      'dueDate',
    ]);
    for (const r of m.rows) expect(r.status, r.key).toBe('match');
    expect(m.highlighted).toBe(0);
  });

  it('AC1 an invoice Hedgile computed from lots is not compared here (the three-way match does it)', () => {
    const m = termsMatch(input({ printed: null }));
    expect(m).toMatchObject({ applies: false, rows: [], highlighted: 0 });
    expect(m.reason).toMatch(/^Not a printed invoice/);
  });

  it('AC2 unit prices are compared with the QP average converted to the printed unit ($/MT x 1000, $/lb / 2.20462262)', () => {
    const rows = byKey(termsMatch(input()));
    expect(rows['price:Ni']).toMatchObject({
      unit: '$/MT',
      contract: '8015',
      invoice: '8015.00000',
      deviation: '0.00000',
    });
    expect(rows['price:Co']).toMatchObject({
      unit: '$/lb',
      contract: '13.83457',
      invoice: '13.83458',
      status: 'match',
    });
    expect(rows['price:Co']?.source).toBe(
      'Provisional QP 2018-12-03 to 2018-12-14, MB Cobalt (MBLL)'
    );
    // the same Ni price printed per lb: 8,015 $/MT = 3.63554 $/lb
    const perLb = termsMatch(
      input({
        printed: printed({
          priceLines: [
            {
              metal: 'Ni',
              priceUnit: 'USD/lb',
              unitPrice: '3.63554',
              payablePct: '70',
              payableAmount: '1',
            },
          ],
        }),
        lines: [line('Ni')],
      })
    );
    expect(byKey(perLb)['price:Ni']).toMatchObject({ contract: '3.63554', status: 'match' });
  });

  it('AC2 no price published in the QP is n/a, never flagged; an estimated QP says so', () => {
    const rows = byKey(
      termsMatch(input({ lines: [line('Ni', { priceKg: null, qpEstimated: true }), line('Co')] }))
    );
    expect(rows['price:Ni']).toMatchObject({
      status: 'not_comparable',
      highlighted: false,
      contract: null,
    });
    expect(rows['price:Ni']?.source).toMatch(/\(estimated\).*no price published/);
    expect(rows['pricingMonth:Ni']?.source).toMatch(/estimated/);
  });

  it('AC3 a charge on the invoice but not on the contract, or on the contract but not on the invoice, is flagged', () => {
    const m = termsMatch(
      input({
        printed: printed({
          charges: [
            ...printed().charges,
            {
              code: 'DC',
              name: 'Delivery costs',
              unitBasis: null,
              rate: null,
              amount: null,
              onFinal: true,
            },
          ],
        }),
        contract: {
          ...input().contract,
          charges: [
            ...input().contract.charges,
            charge({ code: 'INS', description: 'Insurance', amountPerWmt: '2' }),
          ],
        },
      })
    );
    const rows = byKey(m);
    expect(rows['charge:DC']).toMatchObject({
      status: 'one_side',
      highlighted: true,
      contract: null,
    });
    expect(rows['charge:DC']?.note).toMatch(/^On the invoice only/);
    expect(rows['charge:INS']).toMatchObject({
      status: 'one_side',
      highlighted: true,
      invoice: null,
    });
    expect(rows['charge:INS']?.note).toMatch(/^On the contract only/);
    expect(m.highlighted).toBe(2);
  });

  it('AC3 printed charges find their contract charge by code (punctuation ignored) or by name', () => {
    const charges = [charge({}), charge({ code: 'TREATMEN', description: 'Treatment' })];
    expect(contractChargeFor({ code: 'SH', name: 'Shipping & Handling' }, charges)?.code).toBe(
      'S&H'
    );
    expect(contractChargeFor({ code: 'TC', name: 'Treatment Charge' }, charges)?.code).toBe(
      'TREATMEN'
    );
    expect(contractChargeFor({ code: 'DC', name: 'Delivery costs' }, charges)).toBeUndefined();
  });

  it('AC4 GLN-PI-2018-0412 vs PC000001: payable 70/46, charges 80/35 per WMT, 90 %, USD, due 2018-12-25, FOB Prony Bay and New Caledonia match', () => {
    const rows = byKey(termsMatch(input()));
    expect(rows['payable:Ni']).toMatchObject({ contract: '70', invoice: '70.00', status: 'match' });
    expect(rows['payable:Co']).toMatchObject({ contract: '46', invoice: '46.00', status: 'match' });
    expect(rows['charge:S&H']).toMatchObject({
      unit: 'USD/WMT',
      contract: '80 (deducted)',
      invoice: '80 (deducted)',
      status: 'match',
    });
    expect(rows['charge:TC']).toMatchObject({ contract: '35 (deducted)', status: 'match' });
    expect(rows['provisionalPct']).toMatchObject({
      contract: '90',
      invoice: '90',
      status: 'match',
    });
    expect(rows['currency']).toMatchObject({ contract: 'USD', invoice: 'USD', status: 'match' });
    expect(rows['dueDate']).toMatchObject({
      contract: '2018-12-25',
      invoice: '2018-12-25',
      status: 'match',
    });
    expect(rows['dueDate']?.source).toBe(
      'Invoice date 2018-12-20 + 5 days (provisional payment days)'
    );
    expect(rows['incoterm']).toMatchObject({
      contract: 'FOB (Incoterms 2020)',
      invoice: 'FOB',
      status: 'match',
    });
    expect(rows['incotermPlace']).toMatchObject({
      contract: 'Port of Loading in Prony Bay New Caledonia',
      invoice: 'Port of Prony Bay, New Caledonia',
      status: 'match',
    });
    expect(rows['origin']).toMatchObject({
      contract: 'New Caledonia (NC)',
      invoice: 'New Caledonia (NC)',
      status: 'match',
    });
  });

  it('AC4 a contract that states no incoterm or origin shows "not stated", never a mismatch', () => {
    const rows = byKey(
      termsMatch(
        input({
          contract: {
            ...input().contract,
            incoterm: null,
            incotermPlace: null,
            originCountry: null,
          },
        })
      )
    );
    for (const key of ['incoterm', 'incotermPlace', 'origin']) {
      expect(rows[key], key).toMatchObject({
        status: 'not_stated',
        highlighted: false,
        contract: null,
      });
    }
  });

  it('AC5 deviations beyond the Settings tolerance are highlighted, at the tolerance they pass', () => {
    // 8,015 x 1.05 = 8,415.75: exactly 5 % passes, one cent more is highlighted
    const at = (price: string, tolerancePct = 5) =>
      byKey(
        termsMatch(
          input({
            tolerancePct,
            printed: printed({
              priceLines: [
                {
                  metal: 'Ni',
                  priceUnit: '$/MT',
                  unitPrice: price,
                  payablePct: '70',
                  payableAmount: '1',
                },
              ],
            }),
            lines: [line('Ni')],
          })
        )
      )['price:Ni'];
    expect(at('8415.75')).toMatchObject({
      status: 'match',
      deviation: '5.00000',
      highlighted: false,
    });
    expect(at('8415.76')).toMatchObject({ status: 'deviation', highlighted: true });
    expect(at('8415.76', 10)).toMatchObject({ status: 'match' });
    // a charge rate 2 % off passes at 5 % (a larger deduction reads negative), the direction turned round does not
    const rows = byKey(
      termsMatch(
        input({
          printed: printed({
            charges: [
              {
                code: 'SH',
                name: 'Shipping & Handling',
                unitBasis: '$/WMT',
                rate: '81.6',
                amount: '-1',
                onFinal: false,
              },
              {
                code: 'TC',
                name: 'Treatment Charge',
                unitBasis: '$/WMT',
                rate: '35',
                amount: '1',
                onFinal: false,
              },
            ],
          }),
        })
      )
    );
    expect(rows['charge:S&H']).toMatchObject({ status: 'match', deviation: '-2.00000' });
    expect(rows['charge:TC']).toMatchObject({
      status: 'deviation',
      invoice: '+35 (added)',
      highlighted: true,
    });
  });

  it('AC5 exact-match fields (currency, incoterm, origin, payable %, basis, due date, pricing month) are highlighted on any difference', () => {
    const m = termsMatch(
      input({
        currency: 'EUR',
        dueDate: '2018-12-27',
        printed: printed({
          incoterm: 'CIF Port of Shanghai (Incoterms 2020)',
          countryOfOrigin: 'Australia',
          pricingMonth: '2018-11',
          priceLines: [
            {
              metal: 'Ni',
              priceUnit: '$/MT',
              unitPrice: '8015',
              payablePct: '70.01',
              payableAmount: '1',
            },
            {
              metal: 'Co',
              priceUnit: '$/lb',
              unitPrice: '13.83458',
              payablePct: '46',
              payableAmount: '1',
            },
          ],
          charges: [
            {
              code: 'SH',
              name: 'Shipping & Handling',
              unitBasis: '$/DMT',
              rate: '80',
              amount: '-1',
              onFinal: false,
            },
            printed().charges[1]!,
          ],
        }),
        tolerancePct: 50,
      })
    );
    const rows = byKey(m);
    expect(rows['payable:Ni']).toMatchObject({ status: 'deviation', deviation: '0.01' });
    expect(rows['currency']).toMatchObject({ status: 'deviation', invoice: 'EUR' });
    // Hedgile's prices are in USD: an EUR price has nothing to be compared with
    expect(rows['price:Ni']).toMatchObject({
      status: 'not_comparable',
      note: 'Hedgile prices are in USD',
    });
    expect(rows['incoterm']).toMatchObject({ status: 'deviation', invoice: 'CIF' });
    expect(rows['incotermPlace']).toMatchObject({
      status: 'deviation',
      invoice: 'Port of Shanghai',
    });
    expect(rows['origin']).toMatchObject({ status: 'deviation', invoice: 'Australia (AU)' });
    expect(rows['dueDate']).toMatchObject({ status: 'deviation', deviation: '+2 days' });
    expect(rows['pricingMonth:Ni']).toMatchObject({ status: 'deviation' });
    expect(rows['chargeBasis:S&H']).toMatchObject({
      status: 'deviation',
      contract: 'per WMT',
      invoice: 'per DMT',
    });
    expect(m.rows.filter((r) => r.highlighted).map((r) => r.key)).toEqual([
      'payable:Ni',
      'pricingMonth:Ni',
      'pricingMonth:Co',
      'chargeBasis:S&H',
      'currency',
      'incoterm',
      'incotermPlace',
      'origin',
      'dueDate',
    ]);
  });

  it('AC5 the place rule: case, punctuation, "Port of" and "Port of Loading in" are ignored', () => {
    expect(splitPrintedIncoterm('FOB Port of Prony Bay, New Caledonia')).toEqual({
      rule: 'FOB',
      place: 'Port of Prony Bay, New Caledonia',
    });
    expect(splitPrintedIncoterm('cif Shanghai (Incoterms 2020)')).toEqual({
      rule: 'CIF',
      place: 'Shanghai',
    });
    expect(normalisePlace('Port of Loading in Prony Bay New Caledonia')).toBe(
      'prony bay new caledonia'
    );
    expect(normalisePlace('PORT OF PRONY BAY, NEW CALEDONIA')).toBe('prony bay new caledonia');
    expect(normalisePlace('Port of Discharge Shanghai')).toBe('shanghai');
  });

  it('AC6 a printed penalty is compared with the penalty engine within the tolerance; one side only is flagged', () => {
    const withPenalty = (amount: string | null, engine: string | null, schedule = true) =>
      byKey(
        termsMatch(
          input({
            printed: printed({
              charges: [
                ...printed().charges,
                ...(amount === null
                  ? []
                  : [
                      {
                        code: 'IP',
                        name: 'Impurity penalties',
                        unitBasis: null,
                        rate: null,
                        amount,
                        onFinal: false,
                      },
                    ]),
              ],
            }),
            contract: { ...input().contract, hasPenaltySchedule: schedule },
            penalty: schedule
              ? {
                  stage: 'provisional',
                  amount: engine,
                  reason: engine === null ? 'No PA analysis' : null,
                }
              : null,
          })
        )
      )['penalty'];
    expect(withPenalty('-18000.00', '18000.00')).toMatchObject({
      status: 'match',
      contract: '-18000',
      invoice: '-18000.00',
    });
    expect(withPenalty('-18500.00', '18000.00')).toMatchObject({
      status: 'match',
      deviation: '-2.77778',
    });
    expect(withPenalty('-20000.00', '18000.00')).toMatchObject({
      status: 'deviation',
      highlighted: true,
    });
    expect(withPenalty(null, '18000.00')).toMatchObject({
      status: 'one_side',
      highlighted: true,
      invoice: null,
    });
    expect(withPenalty(null, '0.00')).toMatchObject({ status: 'match' });
    expect(withPenalty('-18000.00', null, false)).toMatchObject({
      status: 'one_side',
      highlighted: true,
      contract: null,
    });
    expect(withPenalty('-18000.00', null)).toMatchObject({
      status: 'not_comparable',
      note: 'No PA analysis',
    });
    expect(withPenalty(null, null, false)).toBeUndefined();
    // the printed penalty is not also compared as a charge
    expect(
      termsMatch(
        input({
          printed: printed({
            charges: [
              {
                code: 'IP',
                name: 'Impurity penalties',
                unitBasis: null,
                rate: null,
                amount: '-1',
                onFinal: false,
              },
            ],
          }),
        })
      ).rows.some((r) => r.key === 'charge:IP')
    ).toBe(false);
  });
});
