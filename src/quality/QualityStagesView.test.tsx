// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { SettingsNav } from '../settings/SettingsNav';
import { precedenceRule, QualityStagesView } from './QualityStagesView';
import type { QualityStage } from './stages';

afterEach(cleanup);

const stage = (
  code: string,
  name: string,
  status: QualityStage['status'],
  sortOrder: number
): QualityStage => ({
  id: `qs_${code.toLowerCase()}`,
  code,
  name,
  description: `${name} analysis`,
  status,
  sortOrder,
});

const seed: QualityStage[] = [
  stage('FA', 'Final', 'active', 7),
  stage('TA', 'Typical', 'active', 1),
  stage('PA', 'Provisional', 'active', 2),
  stage('LA', 'Lab', 'locked', 3),
  stage('EX', 'Exchange', 'locked', 4),
  stage('VA', 'Vendor', 'locked', 5),
  stage('UA', 'Umpire', 'locked', 6),
  stage('IS', 'ISO', 'locked', 8),
];

function show(stages: QualityStage[], isAdmin = true) {
  const router = createMemoryRouter(
    [{ path: '*', element: <QualityStagesView stages={stages} isAdmin={isAdmin} /> }],
    { initialEntries: ['/settings/quality-stages'] }
  );
  return render(<RouterProvider router={router} />);
}

function steps() {
  const card = screen.getByRole('region', { name: 'Precedence' });
  return within(card)
    .getAllByRole('listitem')
    .map((li) => li.textContent ?? '')
    .filter((t) => t !== '');
}

describe('Quality stages page', () => {
  it('AC1: the precedence card lists the active stages in sort order and follows (de)activation', () => {
    const first = show(seed);
    expect(steps()).toEqual(['TA Typical', 'PA Provisional', 'FA Final']);
    const card = screen.getByRole('region', { name: 'Precedence' });
    expect(within(card).getByText('Final if present, else Provisional, else Typical')).toBeTruthy();
    expect(card.querySelector('[aria-current="true"]')?.textContent).toContain('FA');
    first.unmount();

    // PA deactivated: it leaves the precedence card and moves to the inactive list.
    const deactivated = seed.map((s) =>
      s.code === 'PA' ? { ...s, status: 'inactive' as const } : s
    );
    const second = show(deactivated);
    expect(steps()).toEqual(['TA Typical', 'FA Final']);
    expect(screen.getByText('Final if present, else Typical')).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Inactive stages' })).getByRole('button', {
        name: 'Activate',
      })
    ).toBeTruthy();
    second.unmount();

    // Activated again: back in order. Nothing active gives an explicit message.
    show(seed);
    expect(steps()).toHaveLength(3);
    expect(precedenceRule([])).toBe('No stage is active.');
  });

  it('AC2: active and locked stages are two lists; locked stages have no edit or deactivate button', () => {
    show(seed);
    const active = screen.getByRole('region', { name: 'Active stages' });
    const later = screen.getByRole('region', { name: 'Available later' });
    expect(within(active).getAllByRole('button', { name: 'Deactivate' })).toHaveLength(3);
    expect(within(active).getAllByRole('link', { name: /^Edit / })).toHaveLength(3);
    expect(within(active).queryByText('Lab')).toBeNull();
    for (const name of ['Lab', 'Exchange', 'Vendor', 'Umpire', 'ISO']) {
      expect(within(later).getByText(name)).toBeTruthy();
    }
    expect(within(later).queryByRole('button')).toBeNull();
    expect(within(later).queryByRole('link')).toBeNull();
  });

  it('AC3: New stage is a labelled pill button (admins only)', () => {
    const { unmount } = show(seed);
    const link = screen.getByRole('link', { name: 'New stage' });
    expect(link).toHaveClass('button', 'button--primary');
    expect(link).toHaveAttribute('href', '/settings/quality-stages?new');
    unmount();
    show(seed, false);
    expect(screen.queryByRole('link', { name: 'New stage' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).toBeNull();
  });

  it('AC4: the Settings sub-menu groups the locked sections under Coming later with a lock icon', () => {
    const router = createMemoryRouter([{ path: '*', element: <SettingsNav /> }], {
      initialEntries: ['/settings'],
    });
    render(<RouterProvider router={router} />);
    expect(screen.getByText('Coming later')).toBeTruthy();
    const later = screen.getByRole('list', { name: 'Coming later' });
    for (const label of ['Connections', 'Ledgers', 'Valuation & result recognition']) {
      const link = within(later).getByRole('link', { name: new RegExp(label) });
      expect(within(link).getByText(`${label} is locked`)).toBeTruthy();
    }
    const nav = screen.getByRole('navigation', { name: 'Settings' });
    expect(within(nav).getAllByRole('list')[0]!.textContent).not.toContain('Connections');
    expect(within(nav).getByRole('link', { name: 'Quality stages' })).toBeTruthy();
  });
});
