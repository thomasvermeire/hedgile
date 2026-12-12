// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RecordTab } from '../ui/RecordPage';
import { ContractTabBar } from './ContractTabBar';
import { NewContractPage } from './ContractOverviewPage';
import { overviewTabs } from './overview';
import { DEFAULT_PINS, PINS_KEY, readPins } from './section-pins';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const formTabs: RecordTab[] = [
  { id: 'details', label: 'Details' },
  { id: 'item', label: 'Item and quality', hasError: true },
  { id: 'pricing-conditions', label: 'Pricing conditions' },
  { id: 'charges', label: 'Charges and limits' },
];

/** The bar with a current section it keeps itself, and the open section written out below it. */
function Bar({ saved = true }: { saved?: boolean }) {
  return <Stateful saved={saved} />;
}
function Stateful({ saved }: { saved: boolean }) {
  const [current, setCurrent] = useState('details');
  return (
    <>
      <ContractTabBar formTabs={formTabs} current={current} onSelect={setCurrent} saved={saved} />
      <p data-testid="open">{current}</p>
    </>
  );
}

const activityTabs = () =>
  within(screen.getByRole('tablist', { name: 'Contract activity' }))
    .getAllByRole('tab')
    .map((t) => t.textContent);
const more = () => screen.getByRole('button', { name: /^(More|Quality|Waterfall)/ });

/** The CSS bodies of every rule whose selector list contains exactly this selector. */
function rulesFor(selector: string): string[] {
  const css = readFileSync('src/styles/app.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const bodies: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (match[1] ?? '').split(',').map((s) => s.trim());
    if (selectors.includes(selector)) bodies.push(match[2] ?? '');
  }
  return bodies;
}

describe('Tab bar', () => {
  it('AC1 the contract terms tabs render as a segmented control', () => {
    const { container } = render(<Bar />);
    const terms = screen.getByRole('tablist', { name: 'Contract terms' });
    expect(terms).toHaveClass('segmented');
    expect(
      within(terms)
        .getAllByRole('tab')
        .map((t) => t.textContent)
    ).toEqual([
      'Details',
      'Item and quality',
      'Pricing conditions',
      'Charges and limits',
      'Pricing lines',
      'Hedging lines',
    ]);
    expect(within(terms).getByRole('tab', { name: 'Details' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(within(terms).getByRole('img', { name: 'has errors' })).toBeInTheDocument();
    // the terms come first in the bar
    expect(container.querySelector('.contract-tabbar')?.firstElementChild).toBe(terms);
  });

  it('AC2 the pinned sections are tabs after the segmented control, with a More menu', () => {
    render(<Bar />);
    const terms = screen.getByRole('tablist', { name: 'Contract terms' });
    const activity = screen.getByRole('tablist', { name: 'Contract activity' });
    expect(terms.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(activityTabs()).toEqual(['Deliveries and lots', 'Invoices']);
    expect(within(activity).getByRole('button', { name: 'More' })).toHaveAttribute(
      'aria-haspopup',
      'true'
    );
  });

  it('AC6 the More menu lists the unpinned sections and the open one shows on the More button, underlined', async () => {
    render(<Bar />);
    await userEvent.click(more());
    const menu = screen.getByRole('group', { name: 'More sections' });
    expect(screen.getByText('Pin a section to keep it in the bar')).toBeInTheDocument();
    // the owner's order: Deliveries and lots, Quality, Invoices, Documents, Waterfall
    expect(
      within(menu)
        .getAllByRole('button')
        .filter((b) => !b.hasAttribute('aria-pressed'))
        .map((b) => b.textContent)
    ).toEqual(['Deliveries and lots', 'Quality', 'Invoices', 'Documents', 'Waterfall']);
    for (const label of ['Quality', 'Waterfall', 'Documents']) {
      expect(within(menu).getByRole('button', { name: label })).toBeInTheDocument();
      expect(within(menu).getByRole('button', { name: `Pin ${label}` })).toHaveAttribute(
        'aria-pressed',
        'false'
      );
    }
    await userEvent.click(within(menu).getByRole('button', { name: 'Waterfall' }));
    expect(screen.getByTestId('open')).toHaveTextContent('waterfall');
    expect(screen.queryByRole('group', { name: 'More sections' })).toBeNull();
    // the open section shows on the More button, underlined like a tab
    expect(screen.getByRole('button', { name: 'Waterfall' })).toHaveAttribute(
      'data-current',
      'true'
    );
  });

  it('AC3 pinning moves a section into the bar, unpinning moves it out, and a new mount keeps it', async () => {
    const { unmount } = render(<Bar />);
    await userEvent.click(more());
    await userEvent.click(screen.getByRole('button', { name: 'Pin Waterfall' }));
    // the menu stays open after a pin toggle
    expect(screen.getByRole('group', { name: 'More sections' })).toBeInTheDocument();
    expect(activityTabs()).toEqual(['Deliveries and lots', 'Invoices', 'Waterfall']);
    await userEvent.click(screen.getByRole('button', { name: 'Unpin Invoices' }));
    expect(activityTabs()).toEqual(['Deliveries and lots', 'Waterfall']);
    expect(JSON.parse(window.localStorage.getItem(PINS_KEY) ?? 'null')).toEqual([
      'deliveries',
      'waterfall',
    ]);
    unmount();
    render(<Bar />); // a new mount reads what was saved
    expect(activityTabs()).toEqual(['Deliveries and lots', 'Waterfall']);
  });

  it('AC4 saved pins are per user, not per contract: every contract bar reads the same key', () => {
    window.localStorage.setItem(PINS_KEY, JSON.stringify(['quality', 'waterfall']));
    const { unmount } = render(<Bar />);
    expect(activityTabs()).toEqual(['Quality', 'Waterfall']);
    unmount();
    // a reload or another contract mounts a fresh bar: the pins come from the same browser key
    render(<Bar />);
    expect(activityTabs()).toEqual(['Quality', 'Waterfall']);
    expect(PINS_KEY).toBe('hedgile.contract.pins');
  });

  it('Pricing lines and Hedging lines sit in the terms group after Pricing conditions, never in More or the pins', async () => {
    // an older pin of either one is dropped
    window.localStorage.setItem(PINS_KEY, JSON.stringify(['hedging', 'pricing', 'waterfall']));
    render(<Bar />);
    const terms = screen.getByRole('tablist', { name: 'Contract terms' });
    const labels = within(terms)
      .getAllByRole('tab')
      .map((t) => t.textContent);
    expect(labels.slice(labels.indexOf('Pricing conditions') + 2)).toEqual([
      'Pricing lines',
      'Hedging lines',
    ]);
    expect(activityTabs()).toEqual(['Waterfall']);
    await userEvent.click(within(terms).getByRole('tab', { name: 'Hedging lines' }));
    expect(screen.getByTestId('open')).toHaveTextContent('hedging');
    expect(within(terms).getByRole('tab', { name: 'Hedging lines' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await userEvent.click(more());
    const menu = screen.getByRole('group', { name: 'More sections' });
    expect(within(menu).queryByRole('button', { name: 'Hedging lines' })).toBeNull();
    expect(within(menu).queryByRole('button', { name: 'Pricing lines' })).toBeNull();
  });

  it('a new contract shows no Pricing lines or Hedging lines in the terms group', () => {
    render(<Bar saved={false} />);
    const terms = screen.getByRole('tablist', { name: 'Contract terms' });
    expect(within(terms).queryByRole('tab', { name: 'Pricing lines' })).toBeNull();
    expect(within(terms).queryByRole('tab', { name: 'Hedging lines' })).toBeNull();
  });

  it('AC2 the default pins are Deliveries and lots and Invoices', () => {
    expect(DEFAULT_PINS).toEqual(['deliveries', 'invoices']);
    expect(readPins(window.localStorage)).toEqual(['deliveries', 'invoices']);
    window.localStorage.setItem(PINS_KEY, 'not json');
    expect(readPins(window.localStorage)).toEqual(['deliveries', 'invoices']);
    render(<Bar />);
    expect(activityTabs()).toEqual(['Deliveries and lots', 'Invoices']);
  });

  it('AC5 the bar wraps on a narrow screen and has no horizontal scrollbar', () => {
    const { container } = render(<Bar />);
    for (const selector of ['.contract-tabbar', '.contract-tabbar__activity', '.segmented']) {
      const bodies = rulesFor(selector);
      expect(bodies.some((b) => /flex-wrap:\s*wrap/.test(b))).toBe(true);
      for (const body of bodies) expect(body).not.toMatch(/overflow(-x)?:\s*(auto|scroll)/);
    }
    expect(container.querySelector('.contract-tabbar')).not.toBeNull();
    expect(container.querySelector('.contract-tabbar__activity')).not.toBeNull();
    expect(screen.getByRole('tablist', { name: 'Contract terms' })).toHaveClass('segmented');
  });

  it('AC7 a new contract shows how many sections open after saving instead of the activity tabs', () => {
    const router = createMemoryRouter(
      [
        {
          path: '/new',
          element: (
            <NewContractPage
              direction="purchase"
              pickers={{ partners: [], materials: [], references: [] }}
            />
          ),
        },
      ],
      { initialEntries: ['/new'] }
    );
    render(<RouterProvider router={router} />);
    expect(screen.getByText('7 more after saving')).toBeInTheDocument();
    expect(overviewTabs).toHaveLength(7);
    expect(screen.queryByRole('tablist', { name: 'Contract activity' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });

  it('AC1 a saved contract has no Overview tab, in the bar or in the More menu', async () => {
    render(<Bar />);
    expect(activityTabs()).not.toContain('Overview');
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
    await userEvent.click(more());
    const menu = screen.getByRole('group', { name: 'More sections' });
    expect(within(menu).queryByRole('button', { name: 'Overview' })).toBeNull();
    expect(within(menu).queryByRole('button', { name: /Pin Overview/ })).toBeNull();
    expect(overviewTabs.map((t) => t.id)).not.toContain('overview');
  });

  it('AC1 an old pin list that names overview is read without it', () => {
    window.localStorage.setItem(PINS_KEY, JSON.stringify(['overview', 'quality']));
    expect(readPins(window.localStorage)).toEqual(['quality']);
    render(<Bar />);
    expect(activityTabs()).toEqual(['Quality']);
  });

  it('AC5 a new contract says 7 more after saving', () => {
    render(<Bar saved={false} />);
    expect(screen.getByText('7 more after saving')).toBeInTheDocument();
  });
});
