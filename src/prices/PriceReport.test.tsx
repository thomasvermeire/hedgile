// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PriceAverages } from './PriceAverages';
import { UploadReportView } from './PriceFilePanel';
import type { UploadReport } from './types';

afterEach(cleanup);

const report: UploadReport = {
  fileName: 'Metal Quote Table 2019.csv',
  attachmentId: 'att_1',
  added: 19,
  addedByReference: [{ referenceId: 'r', name: 'LME Nickel Cash Settlement', count: 19 }],
  kept: 2,
  conflicts: [
    {
      reference: 'LME Nickel Cash Settlement',
      date: '2019-01-03',
      line: 4,
      existing: '11500.00',
      existingSource: 'manual',
      existingAdjusted: false,
      incoming: '11999.99',
    },
  ],
  flagged: [],
  skipped: [
    {
      reference: 'LME Nickel Cash Settlement',
      date: '2019-01-05',
      line: 6,
      reason: 'Outside the publication calendar',
    },
  ],
  ignoredColumns: [{ header: 'Copper', reason: 'No reference has this name' }],
};

describe('upload report', () => {
  it('AC2: lists differing values next to the price that stays, and what was skipped', () => {
    render(<UploadReportView report={report} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      '19 prices added (LME Nickel Cash Settlement: 19), 2 kept as they are, 1 conflict, 1 skipped.'
    );
    const conflict = screen.getByText('11999.99').closest('tr') as HTMLElement;
    expect(within(conflict).getByText('11500.00 (manual)')).toBeInTheDocument();
    expect(screen.getByText('Outside the publication calendar')).toBeInTheDocument();
    expect(screen.getByText(/Copper: No reference has this name/)).toBeInTheDocument();
  });

  it('AC2: shows no conflict or skipped tables when there are none', () => {
    render(
      <UploadReportView
        report={{
          ...report,
          addedByReference: [],
          conflicts: [],
          skipped: [],
          ignoredColumns: [],
          kept: 22,
          added: 0,
        }}
      />
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('0 prices added, 22 kept as they are');
  });
});

describe('monthly averages', () => {
  it('AC3: January Ni average shows 11,454.55 USD/t', () => {
    render(
      <PriceAverages
        averages={[{ month: '2019-01', average: '11454.55', count: 22 }]}
        unitLabel="USD/t"
      />
    );
    expect(screen.getByRole('columnheader', { name: 'Average (USD/t)' })).toBeInTheDocument();
    const row = screen.getByRole('rowheader', { name: 'Jan 2019' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('11,454.55')).toBeInTheDocument();
  });

  it('AC3: shows an empty card before the first price', () => {
    render(<PriceAverages averages={[]} unitLabel="USD/t" />);
    expect(screen.getByText('No prices yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
