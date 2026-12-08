// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { presetWindow, panWindow, monthsBefore } from './chart-window';
import { PriceChart } from './PriceChart';

afterEach(cleanup);

/** Every weekday from 2018-01-02 to 2018-12-31, price rising slowly. */
function year2018() {
  const points = [];
  let n = 0;
  for (
    let ms = Date.parse('2018-01-02T00:00:00Z');
    ms <= Date.parse('2018-12-31T00:00:00Z');
    ms += 86_400_000
  ) {
    const d = new Date(ms);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    points.push({ date: d.toISOString().slice(0, 10), value: String(11000 + n++) });
  }
  return points;
}

const shown = () => screen.getByTestId('chart-view').textContent;

describe('AC1 chart window', () => {
  it('AC1: opens on the last 3 months, counted from the latest price', () => {
    render(<PriceChart points={year2018()} unitLabel="USD/t" />);
    expect(shown()).toBe('2018-09-30 to 2018-12-31');
    expect(screen.getByRole('button', { name: '3M' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('AC1: the presets 1M, 3M, 6M, 1Y and all set the window', () => {
    render(<PriceChart points={year2018()} unitLabel="USD/t" />);
    const expected: Record<string, string> = {
      '1M': '2018-11-30 to 2018-12-31',
      '3M': '2018-09-30 to 2018-12-31',
      '6M': '2018-06-30 to 2018-12-31',
      '1Y': '2017-12-31 to 2018-12-31',
      All: '2018-01-02 to 2018-12-31',
    };
    for (const [name, range] of Object.entries(expected)) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(shown()).toBe(range);
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('AC1: the window can be dragged, and stays inside the prices', () => {
    render(<PriceChart points={year2018()} unitLabel="USD/t" />);
    fireEvent.click(screen.getByRole('button', { name: '1M' }));
    const svg = screen.getByRole('img');
    // Drag right by a third of the width: earlier dates come into view.
    fireEvent.mouseDown(svg, { clientX: 100 });
    fireEvent.mouseMove(svg, { clientX: 340 });
    fireEvent.mouseUp(svg);
    const [from, to] = (shown() ?? '').split(' to ');
    expect(to && to < '2018-12-31').toBe(true);
    expect(from && from < '2018-11-30').toBe(true);
    // Nothing is pressed any more: the window is custom.
    expect(screen.getByRole('button', { name: '1M' })).toHaveAttribute('aria-pressed', 'false');
    // Dragging far to the left cannot go past the latest price.
    fireEvent.mouseDown(svg, { clientX: 700 });
    fireEvent.mouseMove(svg, { clientX: -5000 });
    fireEvent.mouseUp(svg);
    expect(shown()?.endsWith('to 2018-12-31')).toBe(true);
  });

  it('AC1: arrow keys move the window too', () => {
    render(<PriceChart points={year2018()} unitLabel="USD/t" />);
    const svg = screen.getByRole('img');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(shown()).toBe('2018-09-23 to 2018-12-24');
  });

  it('AC1: says so when there are no prices', () => {
    render(<PriceChart points={[]} unitLabel="USD/t" />);
    expect(screen.getByText('No prices yet.')).toBeInTheDocument();
  });

  it('AC1: window arithmetic clamps month ends and pans inside the range', () => {
    expect(monthsBefore('2019-03-31', 1)).toBe('2019-02-28');
    expect(presetWindow('all', '2018-11-01', '2018-12-31')).toEqual({
      from: '2018-11-01',
      to: '2018-12-31',
    });
    // A window longer than the data shows all of it.
    expect(
      panWindow({ from: '2018-09-30', to: '2018-12-31' }, -10, '2018-11-01', '2018-12-31')
    ).toEqual({
      from: '2018-11-01',
      to: '2018-12-31',
    });
  });
});
