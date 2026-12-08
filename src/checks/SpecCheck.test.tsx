// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAgainstLimits, type ContractSpecCheck } from './spec';
import { SpecCheck } from './SpecCheck';

afterEach(cleanup);

const limits = [
  { element: 'Ni', basis: 'NDW', minPct: '38', maxPct: '42' },
  { element: 'Co', basis: 'NDW', minPct: '2', maxPct: '5' },
];

function check(ni: string): ContractSpecCheck {
  const lines = checkAgainstLimits(limits, [
    { element: 'Ni', percentage: ni, basis: 'NDW' },
    { element: 'Co', percentage: '2.5', basis: 'NDW' },
  ]);
  const withinSpec = lines.every((l) => l.status === 'within');
  return {
    contractId: 'con_1',
    outOfSpecLots: withinSpec ? 0 : 1,
    lots: [
      {
        lotId: 'lot_1',
        lotNumber: '1-20',
        deliveryId: 'del_1',
        deliveryNumber: 'D1',
        stageCode: 'PA',
        source: 'analysis',
        lines,
        withinSpec,
      },
    ],
  };
}

describe('SpecCheck', () => {
  it('AC2 says all lots are within spec and highlights nothing', () => {
    const { container } = render(<SpecCheck check={check('38.7')} />);
    expect(screen.getByText('All lots are within the contract specification.')).toBeTruthy();
    expect(container.querySelectorAll('.check-flagged')).toHaveLength(0);
  });

  it('AC2 highlights the out-of-spec element row only', () => {
    const { container } = render(<SpecCheck check={check('37.5')} />);
    const flagged = container.querySelectorAll('.check-flagged');
    expect(flagged).toHaveLength(1);
    expect(flagged[0]?.textContent).toContain('Ni');
    expect(flagged[0]?.textContent).toContain('Below minimum');
    expect(screen.getByText('1 lot is outside the contract specification.')).toBeTruthy();
  });

  it('AC1 shows min, max and the analysed value of every element', () => {
    render(<SpecCheck check={check('38.7')} />);
    const row = screen.getByText('Ni').closest('tr');
    expect(row?.textContent).toContain('38');
    expect(row?.textContent).toContain('42');
    expect(row?.textContent).toContain('38.7');
  });
});
