import { describe, expect, it } from 'vitest';
import { confirmBody, formErrors } from './confirm-form';
import { allEmpty, limitText, quantityText, toleranceText } from './review-lines';
import { cardSummary, pillText, type SourceStatus } from './review-mode';

describe('how the read-only lines word their values', () => {
  it('C AC3: the quantity reads "<qty> <unit> contained <element>", or its basis, or just the amount', () => {
    expect(
      quantityText({
        quantity: '355',
        unit: 'mt',
        quantityBasis: 'contained_metal',
        quantityBasisElement: 'Ni',
      })
    ).toBe('355 mt contained Ni');
    expect(quantityText({ quantity: '355', unit: 'mt', quantityBasis: 'contained_metal' })).toBe(
      '355 mt contained metal'
    );
    expect(quantityText({ quantity: '10', unit: 'kg', quantityBasis: 'wet_product' })).toBe(
      '10 kg wet product'
    );
    expect(quantityText({ quantity: '10', unit: 'kg', quantityBasis: 'dry_product' })).toBe(
      '10 kg dry product'
    );
    expect(quantityText({ quantity: '10', unit: 'kg' })).toBe('10 kg');
    expect(quantityText({ unit: 'kg', quantityBasis: 'wet_product' })).toBe('');
  });

  it('C AC3: the tolerance reads "± <pct>% · <holder>\'s option", and is empty without a percentage', () => {
    expect(toleranceText({ tolerancePct: '20', toleranceOption: 'seller' })).toBe(
      "± 20% · seller's option"
    );
    expect(toleranceText({ tolerancePct: '20' })).toBe('± 20%');
    expect(toleranceText({ toleranceOption: 'buyer' })).toBe('');
  });

  it('C AC3: a missing limit is an em dash, and a line of blanks is empty', () => {
    expect(limitText('')).toBe('—');
    expect(limitText(undefined)).toBe('—');
    expect(limitText('6')).toBe('6');
    expect(allEmpty({ a: '', b: '  ', c: undefined })).toBe(true);
    expect(allEmpty({ a: '', b: 'x' })).toBe(false);
  });
});

describe('the pill of a card', () => {
  const fields = {
    material: { value: null, confidence: 0, evidence: null },
    quantity: { value: '355 mt', confidence: 0.6, evidence: null },
    tolerancePct: { value: '20', confidence: 1, evidence: null },
  };
  const statusOf = (map: Record<string, SourceStatus>) => (name: string) => map[name] ?? 'missing';

  it('C AC5: averages the confidence of the draft fields that have a value, a field that feeds two form fields once', () => {
    const summary = cardSummary(
      fields,
      ['materialId', 'quantity', 'unit', 'tolerancePct'],
      statusOf({ quantity: 'read', unit: 'read', tolerancePct: 'read' })
    );
    expect(summary.confidence).toBeCloseTo(0.8);
    expect(summary.status).toBe('read');
    expect(pillText(summary)).toBe('Laimon · 80%');
  });

  it('C AC5: one value to check makes the card to check; nothing read makes it not in the PDF', () => {
    const check = cardSummary(
      fields,
      ['quantity', 'tolerancePct'],
      statusOf({ quantity: 'check', tolerancePct: 'read' })
    );
    expect(check.status).toBe('check');
    expect(pillText(check)).toBe('Check · 80%');
    const none = cardSummary(fields, ['materialId'], statusOf({}));
    expect(none).toEqual({ status: 'missing', confidence: null });
    expect(pillText(none)).toBe('Not in PDF');
    expect(cardSummary(fields, [], statusOf({})).status).toBe('missing');
  });
});

describe('the container limits in the confirm body', () => {
  const base = (rows: Record<string, string>) => {
    const form = new FormData();
    form.set('partnerId', 'bp_1');
    form.set('materialId', 'mat_1');
    form.set('quantity', '1');
    form.set('unit', 'mt');
    form.set('pricing.0.metalReferenceId', 'ref_1');
    form.set('pricing.0.metal', 'Nickel');
    form.set('pricing.0.kind', 'final');
    form.set('pricing.0.payablePct', '70');
    form.set('pricing.0.qpRule', 'spot');
    for (const [k, v] of Object.entries(rows)) form.set(k, v);
    return form;
  };

  it('C AC4: rows are sent as containerLimits and left out when there are none', () => {
    const none = confirmBody('purchase_contract', base({}));
    expect(none.ok && 'containerLimits' in none.body).toBe(false);
    const some = confirmBody(
      'purchase_contract',
      base({ 'container.0.containerType': '20ft', 'container.0.maxWmt': '25' })
    );
    expect(some.ok && some.body.containerLimits).toEqual([{ containerType: '20ft', maxWmt: '25' }]);
  });

  it('C AC4: an error on a container row lands on the row the person typed in', () => {
    const form = base({ 'container.1.containerType': '40ft', 'container.1.maxWmt': '0' });
    expect(formErrors('purchase_contract', form, { 'containerLimits.0.maxWmt': 'No' })).toEqual({
      'containerLimits.1.maxWmt': 'No',
    });
  });
});
