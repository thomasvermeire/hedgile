// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ConnectionGroupCard, LockBanner, LockedCard } from './LockedSettings';
import ConnectionsPage from '../routes/settings.connections';
import { connectionGroups, directionLabels, ledgerSections } from './locked-content';
import { ValuationOverview } from './ValuationOverview';

afterEach(cleanup);

describe('LockedSettings', () => {
  it('shows a lock and the explanation on a locked card', () => {
    const section = ledgerSections[0]!;
    render(<LockedCard section={section} />);
    const card = screen.getByRole('region', { name: 'Financial GL' });
    expect(within(card).getByText('Financial GL is locked')).toBeTruthy();
    expect(within(card).getByText(section.explanation)).toBeTruthy();
  });

  it('shows a lock in the banner', () => {
    render(<LockBanner>Coming soon</LockBanner>);
    const note = screen.getByRole('note');
    expect(within(note).getByText('Locked')).toBeTruthy();
    expect(within(note).getByText('Coming soon')).toBeTruthy();
  });

  it('AC1: ERP flows are in three columns by direction, each headed with its arrow', () => {
    const erp = connectionGroups.find((g) => g.id === 'erp')!;
    render(<ConnectionGroupCard group={erp} />);
    const card = screen.getByRole('region', { name: 'ERP' });
    const names = (label: string) =>
      within(within(card).getByRole('region', { name: label }))
        .getAllByRole('listitem')
        .map((li) => li.querySelector('strong')?.textContent);
    expect(names('Into Hedgile')).toEqual([
      'Material master data',
      'Customer master data',
      'Vendor master data',
      'Goods receipts and deliveries',
      'Payments',
    ]);
    expect(names('Both ways')).toEqual(['Purchase orders and contracts']);
    expect(names('From Hedgile')).toEqual(['Invoices', 'GL postings']);
    const heads = within(card).getAllByRole('heading', { level: 3 });
    expect(heads.map((h) => h.textContent)).toEqual([
      '← Into Hedgile',
      '↔ Both ways',
      '→ From Hedgile',
    ]);
    expect(within(card).getByLabelText(/Your ERP and Hedgile/)).toBeTruthy();
    expect(within(card).getByText(erp.connections[0]!.purpose)).toBeTruthy();
  });

  it('AC2: while Connections is locked there are no edit, delete or add buttons and no status badges', () => {
    const { container } = render(
      <>
        {connectionGroups.map((g) => (
          <ConnectionGroupCard key={g.id} group={g} />
        ))}
      </>
    );
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByText('Inactive')).toBeNull();
    expect(container.querySelector('.badge')).toBeNull();
  });

  it('AC3: the page shows a Coming later badge with a lock next to the title, not the dashed notice', () => {
    render(<ConnectionsPage />);
    const title = screen.getByRole('heading', { level: 1 });
    expect(within(title).getByText('Connections')).toBeTruthy();
    expect(within(title).getByText('Coming later')).toBeTruthy();
    expect(within(title).getByText('Locked')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
    expect(screen.getByText('SETTINGS', { exact: false })).toBeTruthy();
  });

  it('AC4: every connection listed today still appears under its direction', () => {
    render(<ConnectionsPage />);
    const all = connectionGroups.flatMap((g) => g.connections);
    expect(all.length).toBe(12);
    for (const c of all) {
      const card = screen.getByRole('region', {
        name: connectionGroups.find((g) => g.connections.includes(c))!.title,
      });
      const column = within(card).getByRole('region', { name: directionLabels[c.direction] });
      expect(within(column).getByText(c.name)).toBeTruthy();
    }
    const market = screen.getByRole('region', { name: 'Market' });
    expect(within(market).getByText('LME / Reuters prices')).toBeTruthy();
    expect(within(market).getByText('ECB FX rates')).toBeTruthy();
  });

  it('shows each company valuation method read-only', () => {
    render(
      <ValuationOverview
        valuations={[
          { id: 'c1', name: 'Hedgile Limited', method: 'WAVG' },
          { id: 'c2', name: 'Other BV', method: null },
        ]}
      />
    );
    expect(screen.getByText('Hedgile Limited')).toBeTruthy();
    expect(screen.getByText('WAVG')).toBeTruthy();
    expect(screen.getByText('Not set')).toBeTruthy();
    expect(screen.getByText('Stock valuation is read-only here')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
  });
});
