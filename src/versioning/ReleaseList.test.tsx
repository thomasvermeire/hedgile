// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ReleaseList } from './ReleaseList';
import { releases } from './releases';

afterEach(cleanup);

describe('ReleaseList', () => {
  it('lists releases newest first with changes grouped by type', () => {
    render(<ReleaseList releases={releases} currentVersion="0.3.16" />);
    const items = screen.getAllByRole('listitem').filter((li) => li.classList.contains('release'));
    expect(items).toHaveLength(releases.length);
    const newest = within(items[0] as HTMLElement);
    expect(newest.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.16');
    expect(newest.getByText('Running')).toBeInTheDocument();
    expect(newest.getByText('Changes since v0.3.15')).toBeInTheDocument();
    // a type with no changes in a release gets no heading
    expect(newest.getByRole('heading', { name: 'Stories' })).toBeInTheDocument();
    expect(newest.getByRole('heading', { name: 'Improvements' })).toBeInTheDocument();
    expect(newest.queryByRole('heading', { name: 'Bugs' })).toBeNull();
    const v0315 = within(items[1] as HTMLElement);
    expect(v0315.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.15');
    expect(v0315.queryByText('Running')).toBeNull();
    expect(v0315.getByText('Changes since v0.3.14')).toBeInTheDocument();
    expect(v0315.queryByRole('heading', { name: 'Stories' })).toBeNull();
    expect(v0315.getByRole('heading', { name: 'Improvements' })).toBeInTheDocument();
    expect(v0315.getByRole('heading', { name: 'Bugs' })).toBeInTheDocument();
    const v0314 = within(items[2] as HTMLElement);
    expect(v0314.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.14');
    expect(v0314.queryByText('Running')).toBeNull();
    expect(v0314.getByText('Changes since v0.3.13')).toBeInTheDocument();
    expect(v0314.queryByRole('heading', { name: 'Stories' })).toBeNull();
    expect(v0314.getByRole('heading', { name: 'Improvements' })).toBeInTheDocument();
    expect(v0314.getByRole('heading', { name: 'Bugs' })).toBeInTheDocument();
    const v0313 = within(items[3] as HTMLElement);
    expect(v0313.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.13');
    expect(v0313.queryByText('Running')).toBeNull();
    expect(v0313.getByText('Changes since v0.3.12')).toBeInTheDocument();
    expect(v0313.getByRole('heading', { name: 'Improvements' })).toBeInTheDocument();
    expect(v0313.queryByRole('heading', { name: 'Bugs' })).toBeNull();
    const v0312 = within(items[4] as HTMLElement);
    expect(v0312.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.12');
    expect(v0312.queryByText('Running')).toBeNull();
    expect(v0312.getByText('Changes since v0.3.11')).toBeInTheDocument();
    expect(v0312.getByRole('heading', { name: 'Stories' })).toBeInTheDocument();
    expect(v0312.getByRole('heading', { name: 'Improvements' })).toBeInTheDocument();
    expect(v0312.getByRole('heading', { name: 'Bugs' })).toBeInTheDocument();
    const v0311 = within(items[5] as HTMLElement);
    expect(v0311.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.11');
    expect(v0311.queryByText('Running')).toBeNull();
    expect(v0311.getByText('Changes since v0.3.10')).toBeInTheDocument();
    // a type with no changes in a release gets no heading
    expect(v0311.getByRole('heading', { name: 'Stories' })).toBeInTheDocument();
    expect(v0311.queryByRole('heading', { name: 'Improvements' })).toBeNull();
    expect(v0311.queryByRole('heading', { name: 'Bugs' })).toBeNull();
    const v0310 = within(items[6] as HTMLElement);
    expect(v0310.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.10');
    expect(v0310.queryByText('Running')).toBeNull();
    expect(v0310.getByText('Changes since v0.3.9')).toBeInTheDocument();
    expect(v0310.getByRole('heading', { name: 'Improvements' })).toBeInTheDocument();
    const v039 = within(items[7] as HTMLElement);
    expect(v039.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.9');
    expect(v039.queryByText('Running')).toBeNull();
    expect(v039.getByText('Changes since v0.3.8')).toBeInTheDocument();
    // a type with no changes in a release gets no heading
    expect(v039.getByRole('heading', { name: 'Stories' })).toBeInTheDocument();
    expect(v039.queryByRole('heading', { name: 'Improvements' })).toBeNull();
    expect(v039.getByRole('heading', { name: 'Bugs' })).toBeInTheDocument();
    const previous = within(items[8] as HTMLElement);
    expect(previous.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.8');
    expect(previous.queryByText('Running')).toBeNull();
    expect(previous.getByText('Changes since v0.3.7')).toBeInTheDocument();
    expect(previous.getByRole('heading', { name: 'Stories' })).toBeInTheDocument();
    const older = within(items[9] as HTMLElement);
    expect(older.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.7');
    expect(older.getByRole('heading', { name: 'Improvements' })).toBeInTheDocument();
    const evenOlder = within(items[10] as HTMLElement);
    expect(evenOlder.getByRole('heading', { level: 2 })).toHaveTextContent('v0.3.6');
    expect(evenOlder.getByRole('heading', { name: 'Stories' })).toBeInTheDocument();
    expect(evenOlder.getByRole('heading', { name: 'Bugs' })).toBeInTheDocument();
    const oldest = within(items[items.length - 1] as HTMLElement);
    expect(oldest.queryByText('Running')).toBeNull();
    expect(oldest.getByText('First release')).toBeInTheDocument();
    expect(oldest.getByText('Set up the project')).toBeInTheDocument();
  });
});
