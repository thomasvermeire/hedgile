// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SegmentedControl } from './SegmentedControl';

describe('SegmentedControl', () => {
  it('marks the active segment selected and reports clicks', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        label="Company"
        segments={[
          { id: 'general', label: 'General' },
          { id: 'plants', label: 'Plants and storage locations' },
        ]}
        active="general"
        onChange={onChange}
      />
    );
    expect(screen.getByRole('tab', { name: 'General' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Plants and storage locations' }));
    expect(onChange).toHaveBeenCalledWith('plants');
  });

  it('disables a locked segment and shows an error dot', () => {
    render(
      <SegmentedControl
        label="Contract terms"
        segments={[
          { id: 'details', label: 'Details', hasError: true },
          { id: 'x', label: 'Later', locked: true },
        ]}
        active="details"
        onChange={() => undefined}
      />
    );
    expect(screen.getByRole('img', { name: 'has errors' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Later/ }).hasAttribute('disabled')).toBe(true);
  });
});
