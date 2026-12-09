// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReadingRulesPage } from './ReadingRulesPage';
import { RereadButton } from './RereadButton';
import { RuleOffers } from './RuleOffers';
import { TeachMe } from './TeachMe';
import type { ReadingRule } from './rules';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface Call {
  method: string;
  url: string;
  body: unknown;
}

/** A fetch that records its calls and answers each with the given status and body. */
function stubFetch(answer: (call: Call) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const call: Call = {
        method: init.method ?? 'GET',
        url,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      const { status = 200, body } = answer(call);
      return new Response(JSON.stringify(body), { status });
    })
  );
  return calls;
}

const fieldLabels = { deliveryDate: 'Delivery date', endDate: 'End date of the contract' };
const glencore = { id: 'bp_glencore', name: 'Glencore International AG' };

describe('Teach me', () => {
  it('AC5: feedback for one field is shown as a rule with the field name in front, and nothing is saved until Save', async () => {
    const calls = stubFetch(() => ({ status: 201, body: { rules: [] } }));
    const onSaved = vi.fn();
    render(
      <TeachMe draftId="drf_1" fieldLabels={fieldLabels} vendor={glencore} onSaved={onSaved} />
    );
    fireEvent.change(screen.getByLabelText('About'), { target: { value: 'deliveryDate' } });
    fireEvent.change(screen.getByLabelText('Your feedback'), {
      target: { value: 'A month only means the 15th' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review the rule' }));

    const rule = screen.getByLabelText('Rule') as HTMLTextAreaElement;
    expect(rule.value).toBe('Delivery date: A month only means the 15th');
    expect(calls).toEqual([]);
    // the wording can still be changed, and the rule can be limited to the vendor
    fireEvent.change(rule, { target: { value: 'Delivery date: a month only → the 15th' } });
    fireEvent.click(screen.getByLabelText(/Only for Glencore International AG/));
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls).toEqual([
      {
        method: 'POST',
        url: '/api/laimon/drafts/drf_1/rules',
        body: {
          rules: [
            { instruction: 'Delivery date: a month only → the 15th', partnerId: 'bp_glencore' },
          ],
        },
      },
    ]);
    expect(screen.getByRole('status').textContent).toBe('Rule saved.');
  });

  it('AC5: general feedback is kept as written, one rule per line, and Cancel saves nothing', async () => {
    const calls = stubFetch(() => ({ body: {} }));
    render(<TeachMe draftId="drf_1" fieldLabels={fieldLabels} vendor={null} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Your feedback'), {
      target: { value: "Our number is the buyer's reference\nDates are day first" },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Review the rule' }));
    expect((screen.getByLabelText('Rule 1') as HTMLTextAreaElement).value).toBe(
      "Our number is the buyer's reference"
    );
    expect((screen.getByLabelText('Rule 2') as HTMLTextAreaElement).value).toBe(
      'Dates are day first'
    );
    expect(screen.queryByText(/Only for/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calls).toEqual([]);
    expect(screen.getByLabelText('Your feedback')).toBeTruthy();
  });

  it('AC5: empty feedback is not proposed as a rule', () => {
    render(<TeachMe draftId="drf_1" fieldLabels={fieldLabels} vendor={null} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review the rule' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Write what/);
  });
});

describe('Turn your changes into rules', () => {
  const offers = [
    {
      field: 'deliveryDate',
      label: 'Delivery date',
      from: 'December 2018',
      to: '15/12/2018',
      proposal: 'Delivery date: a month only → the 15th of that month',
    },
    {
      field: 'endDate',
      label: 'End date of the contract',
      from: 'April 2019',
      to: '30/04/2019',
      proposal: 'End date of the contract: a month only → the last day of that month',
    },
  ];

  it('AC6: each change is listed with its proposed rule and only the ones the person says yes to are saved', async () => {
    const calls = stubFetch(() => ({ status: 201, body: { rules: [] } }));
    const onSaved = vi.fn();
    render(<RuleOffers draftId="drf_1" offers={offers} vendor={null} onSaved={onSaved} />);
    expect(screen.getByText(/"December 2018" became "15\/12\/2018"/)).toBeTruthy();
    expect(screen.getByText(/"April 2019" became "30\/04\/2019"/)).toBeTruthy();
    expect(calls).toEqual([]);

    fireEvent.change(screen.getByLabelText('Rule for Delivery date'), {
      target: { value: 'Delivery date: a month only → the 15th' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule for Delivery date' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Not now for End date of the contract' }));

    expect(calls).toEqual([
      {
        method: 'POST',
        url: '/api/laimon/drafts/drf_1/rules',
        body: {
          rules: [{ instruction: 'Delivery date: a month only → the 15th', partnerId: null }],
        },
      },
    ]);
    // both are dealt with: the panel is gone
    expect(screen.queryByText('Turn your changes into rules')).toBeNull();
  });

  it('AC6: with no changes there is nothing to offer', () => {
    render(<RuleOffers draftId="drf_1" offers={[]} vendor={null} onSaved={vi.fn()} />);
    expect(screen.queryByText('Turn your changes into rules')).toBeNull();
  });
});

describe('Re-read with current rules', () => {
  it('AC7: with Laimon the button reads the document again and the page loads the new version', async () => {
    const calls = stubFetch(() => ({ body: { mode: 'laimon', version: 2, changed: 3 } }));
    const onChanged = vi.fn();
    render(<RereadButton draftId="drf_1" readingCount={1} laimonAvailable onChanged={onChanged} />);
    fireEvent.click(screen.getByRole('button', { name: 'Re-read with current rules' }));
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/version 2: 3 values changed/)
    );
    expect(calls).toEqual([
      { method: 'POST', url: '/api/laimon/drafts/drf_1/reread', body: undefined },
    ]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('AC7: without Laimon it shows the sentence for Claude, looks for the reading until it arrives and then shows the comparison', async () => {
    stubFetch(() => ({
      body: {
        mode: 'claude',
        sentence: 'Read document drf_1 in Hedgile again with the current rules.',
      },
    }));
    const onChanged = vi.fn();
    const { rerender } = render(
      <RereadButton draftId="drf_1" readingCount={1} onChanged={onChanged} pollMs={20} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Re-read with current rules' }));
    await screen.findByText('Read document drf_1 in Hedgile again with the current rules.');
    expect(screen.getByText(/Waiting for the new reading/)).toBeTruthy();
    // the page is loaded again now and then while it waits
    await waitFor(() => expect(onChanged.mock.calls.length).toBeGreaterThan(1));
    // Claude's reading arrives: version 2 is there, polling stops and the page shows the comparison
    rerender(<RereadButton draftId="drf_1" readingCount={2} onChanged={onChanged} pollMs={20} />);
    expect(screen.getByText(/The new reading arrived/)).toBeTruthy();
    const calls = onChanged.mock.calls.length;
    await new Promise((r) => setTimeout(r, 80));
    expect(onChanged.mock.calls.length).toBe(calls);
  });

  it('AC7: a refused re-read shows the reason', async () => {
    stubFetch(() => ({
      status: 400,
      body: {
        error: 'invalid',
        issues: { form: 'Attach the PDF to this draft before it is read again' },
      },
    }));
    render(<RereadButton draftId="drf_1" readingCount={1} laimonAvailable onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Re-read with current rules' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Attach the PDF/);
  });
});

describe('Settings > Document reading page', () => {
  const rule = (over: Partial<ReadingRule>): ReadingRule => ({
    id: 'rul_1',
    kind: 'purchase_contract',
    partnerId: null,
    partnerName: null,
    instruction: "Our contract number is the buyer's reference",
    example: null,
    active: true,
    authorId: 'u1',
    author: 'Ann Admin',
    sourceDraftId: 'drf_1',
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt: '2026-12-09T10:00:00.000Z',
    ...over,
  });
  const kinds = [
    { id: 'purchase_contract', label: 'Purchase contract (from the vendor)' },
    { id: 'final_invoice', label: 'Final invoice' },
  ];
  const render_ = (isAdmin: boolean, rules: ReadingRule[], onChanged = vi.fn()) =>
    render(
      <MemoryRouter>
        <ReadingRulesPage
          rules={rules}
          kinds={kinds}
          vendors={[glencore]}
          isAdmin={isAdmin}
          onChanged={onChanged}
        />
      </MemoryRouter>
    );

  it('AC1: the list shows each rule with kind, vendor, who taught it and when, and filters by document kind', () => {
    render_(true, [
      rule({}),
      rule({
        id: 'rul_2',
        kind: 'final_invoice',
        instruction: 'Use the net total',
        partnerId: 'bp_glencore',
        partnerName: 'Glencore International AG',
        active: false,
      }),
    ]);
    expect(screen.getAllByText('Ann Admin · 09 Dec 2026', { exact: false })).toHaveLength(2);
    expect(screen.getAllByText('Every vendor').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'final_invoice' } });
    expect(screen.queryByText("Our contract number is the buyer's reference")).toBeNull();
    expect(screen.getByText('Use the net total')).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
  });

  it('AC1: an admin adds a rule, edits it and turns it off; each saves through the API', async () => {
    const calls = stubFetch(() => ({ body: { rule: {} } }));
    const onChanged = vi.fn();
    render_(true, [rule({})], onChanged);
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    fireEvent.change(screen.getByLabelText('Rule'), { target: { value: 'Use the net total' } });
    fireEvent.change(screen.getByLabelText('Document kind'), {
      target: { value: 'final_invoice' },
    });
    fireEvent.change(screen.getByLabelText('Vendor'), { target: { value: 'bp_glencore' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /Edit rule Our contract number/ }));
    fireEvent.change(screen.getByLabelText('Rule'), {
      target: { value: 'Our number is the buyer ref' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /Turn off rule Our contract number/ }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(3));
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      [
        'POST',
        '/api/reading-rules',
        {
          kind: 'final_invoice',
          instruction: 'Use the net total',
          example: '',
          partnerId: 'bp_glencore',
        },
      ],
      [
        'PUT',
        '/api/reading-rules/rul_1',
        { instruction: 'Our number is the buyer ref', example: '', partnerId: null },
      ],
      ['PUT', '/api/reading-rules/rul_1', { active: false }],
    ]);
  });

  it('AC1: a member sees the rules without any button to change them', () => {
    render_(false, [rule({})]);
    expect(screen.getByText("Our contract number is the buyer's reference")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add rule' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Edit rule/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Turn off/ })).toBeNull();
    expect(screen.getByText(/Only an admin can change rules here/)).toBeTruthy();
  });
});
