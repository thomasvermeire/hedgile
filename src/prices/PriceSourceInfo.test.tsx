// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PriceSourceInfo } from './PriceSourceInfo';

afterEach(cleanup);

describe('AC3 source and last update', () => {
  it('AC3: an upload shows its file name as a link to the file, and the time of the update', () => {
    render(
      <PriceSourceInfo
        source={{
          type: 'upload',
          fileName: 'Metal Quote Table.csv',
          attachmentId: 'att_1',
          updatedAt: '2026-12-08T09:30:12.000Z',
        }}
      />
    );
    expect(screen.getByText('Upload', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Metal Quote Table.csv' })).toHaveAttribute(
      'href',
      '/attachments/att_1'
    );
    expect(screen.getByText(/^08 Dec 2026, \d\d:\d\d$/)).toBeInTheDocument();
  });

  it('AC3: a manual entry shows Manual and no file link', () => {
    render(
      <PriceSourceInfo
        source={{
          type: 'manual',
          fileName: null,
          attachmentId: null,
          updatedAt: '2026-12-08T09:30:12.000Z',
        }}
      />
    );
    expect(screen.getByText('Source: Manual')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('AC3: an upload without a stored file (the seed) shows the file name as plain text', () => {
    render(
      <PriceSourceInfo
        source={{
          type: 'upload',
          fileName: 'Metal Quote Table (seed)',
          attachmentId: null,
          updatedAt: '2026-12-08T09:30:12.000Z',
        }}
      />
    );
    expect(screen.getByText(/Metal Quote Table \(seed\)/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('AC3: says so when nothing was ever written', () => {
    render(<PriceSourceInfo source={null} />);
    expect(screen.getByText('Last update none yet')).toBeInTheDocument();
  });
});
