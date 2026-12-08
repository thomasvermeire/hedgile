// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReceiptCheck } from './receipt';
import { ReceiptChecks } from './ReceiptChecks';

afterEach(cleanup);

const check: ReceiptCheck = {
  deliveryId: 'del_1',
  deliveryNumber: 'PC000001/01/1',
  contractId: 'con_1',
  thresholdPct: 10,
  flagged: 1,
  lines: [
    {
      key: 'product',
      label: 'Intermediate Product of Nickel Metallurgy',
      expectedKg: '1643518.52',
      receivedKg: '1826872',
      deviationPct: '11.15616',
      flagged: true,
      explanation: 'Hedgile: more than agreed.',
      explanationSource: 'rules',
    },
    {
      key: 'metal:Ni',
      label: 'Nickel',
      expectedKg: '355000',
      receivedKg: '367639.72128',
      deviationPct: '3.56000',
      flagged: false,
      explanation: null,
      explanationSource: null,
    },
  ],
};

describe('ReceiptChecks', () => {
  it('AC1 highlights the product line (+11.2%) with its explanation', async () => {
    const explained: ReceiptCheck = {
      ...check,
      lines: check.lines.map((l) =>
        l.flagged
          ? { ...l, explanation: 'Laimon: 11% more product arrived.', explanationSource: 'laimon' }
          : l
      ),
    };
    const { container } = render(
      <ReceiptChecks checks={[check]} explain={async () => explained} />
    );
    const flagged = container.querySelectorAll('.check-flagged');
    expect(flagged).toHaveLength(1);
    expect(flagged[0]?.textContent).toContain('1,826,872');
    expect(flagged[0]?.textContent).toContain('+11.2%');
    // Hedgile's own explanation first, then Laimon's when it arrives
    expect(screen.getByText(/more than agreed/)).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/11% more product arrived/)).toBeTruthy());
    expect(screen.getByText('Laimon:')).toBeTruthy();
  });

  it('AC2 does not highlight Ni (+3.6%) and asks Laimon for nothing when nothing is flagged', () => {
    let asked = 0;
    const clean: ReceiptCheck = {
      ...check,
      flagged: 0,
      lines: check.lines.filter((l) => !l.flagged),
    };
    const { container } = render(
      <ReceiptChecks
        checks={[clean]}
        explain={async () => {
          asked += 1;
          return null;
        }}
      />
    );
    expect(container.querySelectorAll('.check-flagged')).toHaveLength(0);
    expect(screen.getByText('+3.6%')).toBeTruthy();
    expect(asked).toBe(0);
  });

  it('keeps the flag and Hedgile explanation when Laimon cannot answer', async () => {
    render(<ReceiptChecks checks={[check]} explain={async () => null} />);
    await waitFor(() => expect(screen.getByText(/more than agreed/)).toBeTruthy());
    expect(screen.getByText('Hedgile:')).toBeTruthy();
  });
});
