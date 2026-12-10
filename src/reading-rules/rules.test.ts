import { describe, expect, it } from 'vitest';
import { proposeRuleFromEdit, readingRuleInput, ruleForField, rulesPrompt } from './rules';
import type { ReadingRule } from './rules';

const rule = (over: Partial<ReadingRule> = {}): ReadingRule => ({
  id: 'rul_1',
  kind: 'purchase_contract',
  partnerId: null,
  partnerName: null,
  instruction: "Our contract number is the buyer's reference",
  example: null,
  active: true,
  authorId: 'u1',
  author: 'Ann',
  sourceDraftId: null,
  createdAt: '2026-12-09T10:00:00.000Z',
  updatedAt: '2026-12-09T10:00:00.000Z',
  ...over,
});

describe('reading rule input', () => {
  it('AC1: a rule needs a document kind and a few words; an example and a vendor are optional', () => {
    expect(
      readingRuleInput.safeParse({ kind: 'purchase_contract', instruction: 'Use the buyer ref' })
        .success
    ).toBe(true);
    expect(
      readingRuleInput.safeParse({ kind: 'company', instruction: 'Use the buyer ref' }).success
    ).toBe(false);
    expect(
      readingRuleInput.safeParse({ kind: 'purchase_contract', instruction: 'x' }).success
    ).toBe(false);
  });
});

describe('rules in a prompt', () => {
  it('AC4: each rule is listed with its id, its vendor and its example marked as an illustration', () => {
    const text = rulesPrompt([
      rule(),
      rule({
        id: 'rul_2',
        partnerId: 'bp_1',
        partnerName: 'Glencore',
        instruction: 'Delivery date: a month only → the 15th',
        example: 'December 2018 → 15/12/2018',
      }),
    ]);
    expect(text).toContain("- rul_1: Our contract number is the buyer's reference");
    expect(text).toContain('- rul_2 (only for Glencore): Delivery date: a month only → the 15th');
    expect(text).toContain('Example, an illustration only: December 2018 → 15/12/2018');
    expect(text).toContain('never from an example');
    expect(rulesPrompt([])).toBe('');
  });
});

describe('teaching from the draft page', () => {
  it('AC5: feedback for one field is prefixed with the field name, general feedback is kept as written', () => {
    expect(ruleForField('Delivery date', 'a month only means the 15th')).toBe(
      'Delivery date: a month only means the 15th'
    );
    expect(ruleForField('Delivery date', '  ')).toBe('');
  });

  it('AC6: a month turned into a date of that month proposes "a month only → the 15th of that month"', () => {
    expect(proposeRuleFromEdit('Delivery date', 'December 2018', '15/12/2018')).toBe(
      'Delivery date: a month only → the 15th of that month'
    );
    expect(proposeRuleFromEdit('Delivery date', '2018-12', '2018-12-15')).toBe(
      'Delivery date: a month only → the 15th of that month'
    );
  });

  it('AC6: a month turned into its last day proposes the last day; a 1st, 2nd and 3rd are worded as ordinals', () => {
    expect(proposeRuleFromEdit('End date of the contract', 'April 2019', '30/04/2019')).toBe(
      'End date of the contract: a month only → the last day of that month'
    );
    expect(proposeRuleFromEdit('Date', 'March 2019', '2019-03-01')).toContain('the 1st');
    expect(proposeRuleFromEdit('Date', 'March 2019', '2019-03-02')).toContain('the 2nd');
    expect(proposeRuleFromEdit('Date', 'March 2019', '2019-03-03')).toContain('the 3rd');
    expect(proposeRuleFromEdit('Date', 'March 2019', '2019-03-11')).toContain('the 11th');
  });

  it('AC6: any other change is worded as read A as B, an empty value as a gap, and the unit note of a label is dropped', () => {
    expect(proposeRuleFromEdit('Quantity and unit', '1,643 mt', '1,643,000 kg')).toBe(
      'Quantity and unit: read "1,643 mt" as "1,643,000 kg"'
    );
    expect(proposeRuleFromEdit('Net wet weight (kg)', null, '1,822,932')).toBe(
      'Net wet weight: when the reading finds nothing, use "1,822,932"'
    );
    expect(proposeRuleFromEdit('Buyer name', 'Hedgile', null)).toBe(
      'Buyer name: leave empty when the document says "Hedgile"'
    );
    // a month in another year is not a date of that month
    expect(proposeRuleFromEdit('Delivery date', 'December 2018', '15/12/2019')).toContain('read');
  });
});
