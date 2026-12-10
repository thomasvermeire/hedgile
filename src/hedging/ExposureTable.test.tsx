// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ExposureTable } from './HedgingPage';
import { exposureRange, type ExposureRow } from './quantity-basis';

afterEach(cleanup);

const row = (over: Partial<ExposureRow>): ExposureRow => ({
  ...exposureRange('319500.00000', '10'),
  pricingLineId: 'pl_1',
  contractId: 'con_1',
  contractNumber: 'PC000001',
  metal: 'Nickel',
  side: 'buy',
  ...over,
});

describe('exposure table', () => {
  it('AC2 shows min, expected and max from the tolerance %', () => {
    render(<ExposureTable rows={[row({})]} />);
    const table = screen.getByRole('region', { name: 'Exposure with tolerance' });
    expect(within(table).getByText('± 10 %')).toBeTruthy();
    expect(within(table).getByText('287550.00000')).toBeTruthy();
    expect(within(table).getByText('319500.00000')).toBeTruthy();
    expect(within(table).getByText('351450.00000')).toBeTruthy();
  });

  it('AC2 without a tolerance min and max equal the expected figure', () => {
    const { container } = render(
      <ExposureTable rows={[row({ ...exposureRange('319500.00000', null) })]} />
    );
    expect(container.textContent).toContain('none');
    const cells = ['min', 'expected', 'max'].map(
      (k) => container.querySelector(`[data-exposure="${k}"]`)?.textContent
    );
    expect(new Set(cells)).toEqual(new Set(['319500.00000']));
  });
});
