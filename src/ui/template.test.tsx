// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContextCard, ContextList, ContextPanel, ProgressBar, RecordLayout } from './ContextPanel';
import { DataTable, StatusChip, type Column } from './DataTable';
import { FilterBar } from './FilterBar';
import { formatDate, formatNumber, parseDisplayDate } from './format';
import { CalculatedField, DateField, FormSection, UnitInput } from './FormTemplate';
import { PageHeader } from './PageHeader';

afterEach(cleanup);

function inRouter(element: React.ReactElement) {
  const router = createMemoryRouter(
    [
      { path: '/', element },
      { path: '/things/:id', element: <p>A thing</p> },
    ],
    { initialEntries: ['/'] }
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

describe('list + form template (src/ui)', () => {
  it('AC1: PageHeader shows a breadcrumb trail, the title with its summary and the actions, without any page markup of its own', () => {
    inRouter(
      <PageHeader
        breadcrumb={[{ label: 'Process' }, { label: 'Things', to: '/things/1' }, { label: 'New' }]}
        title="Things"
        badge={<StatusChip>Draft</StatusChip>}
        action={<button type="button">Do it</button>}
      >
        3 things · 12 kg
      </PageHeader>
    );
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(trail).getByRole('link', { name: 'Things' })).toHaveAttribute(
      'href',
      '/things/1'
    );
    expect(within(trail).getByText('New')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Things');
    expect(screen.getByText('3 things · 12 kg')).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Do it' })).toBeInTheDocument();
  });

  it('AC1: PageHeader still takes a plain eyebrow (screens that have not moved over yet)', () => {
    inRouter(<PageHeader eyebrow="Settings" title="Units" />);
    expect(screen.getByText('Settings')).toBeInTheDocument();
  });

  it('AC1: FilterBar has a labelled search and key filters, reports changes and clears', async () => {
    const onSearch = vi.fn();
    const onFilter = vi.fn();
    const onClear = vi.fn();
    render(
      <FilterBar
        search={{ label: 'Search things', value: '', onChange: onSearch }}
        filters={[
          {
            label: 'Colour',
            value: '',
            options: [
              { value: 'r', label: 'Red' },
              { value: 'b', label: 'Blue' },
            ],
            onChange: onFilter,
          },
        ]}
        active
        onClear={onClear}
      />
    );
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search things' }), 'x');
    expect(onSearch).toHaveBeenCalledWith('x');
    expect(screen.getByRole('option', { name: 'Colour: All' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Colour' }), 'b');
    expect(onFilter).toHaveBeenCalledWith('b');
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalled();
  });

  type Row = { id: string; name: string; kg: string; status: string };
  const columns: Column<Row>[] = [
    { key: 'name', header: 'Name', primary: true, render: (r) => r.name },
    { key: 'kg', header: 'Weight', unit: 'kg', numeric: true, render: (r) => r.kg },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusChip tone="success">{r.status}</StatusChip>,
    },
  ];
  const rows: Row[] = [{ id: '7', name: 'Seven', kg: '1,250.5', status: 'Final' }];

  it('AC1: DataTable puts units in the headers, right-aligns numbers, shows status as a chip and opens a row through a link', async () => {
    const { router } = inRouter(
      <DataTable
        caption="Things"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        rowHref={(r) => `/things/${r.id}`}
      />
    );
    expect(screen.getByRole('columnheader', { name: 'Weight kg' })).toHaveClass('is-numeric');
    expect(screen.getByRole('cell', { name: '1,250.5' })).toHaveClass('is-numeric');
    expect(screen.getByText('Final')).toHaveClass('status-chip', 'status-chip--success');
    const open = screen.getByRole('link', { name: 'Seven' });
    expect(open).toHaveAttribute('href', '/things/7');
    await userEvent.click(open);
    expect(router.state.location.pathname).toBe('/things/7');
  });

  it('AC1: DataTable shows its empty message instead of rows', () => {
    inRouter(
      <DataTable
        caption="Things"
        columns={columns}
        rows={[]}
        rowKey={(r) => r.id}
        empty="Nothing here"
        footer="Showing 0 of 0"
      />
    );
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.getByText('Showing 0 of 0')).toBeInTheDocument();
  });

  it('AC1: FormSection groups fields under a heading in a 2 or 3 column grid', () => {
    const { container } = render(
      <FormSection title="Weights" columns={3} aside="Source: here" note="A note">
        <UnitInput label="Weight" name="w" value="5" onChange={() => {}} unit="kg" />
      </FormSection>
    );
    expect(screen.getByRole('region', { name: 'Weights' })).toBeInTheDocument();
    expect(container.querySelector('.form-section__grid--3')).not.toBeNull();
    expect(screen.getByText('Source: here')).toBeInTheDocument();
    expect(screen.getByText('A note')).toBeInTheDocument();
  });

  it('AC1: UnitInput puts the unit after the number as a suffix, or offers a choice of units', async () => {
    function Host() {
      const [value, setValue] = useState('');
      const [unit, setUnit] = useState('kg');
      return (
        <>
          <UnitInput label="Share" name="s" value={value} onChange={setValue} unit="%" />
          <UnitInput
            label="Weight"
            name="w"
            value=""
            onChange={() => {}}
            units={['kg', 'mt']}
            unitName="unit"
            unitValue={unit}
            onUnitChange={setUnit}
          />
        </>
      );
    }
    render(<Host />);
    await userEvent.type(screen.getByLabelText('Share'), '4.5');
    expect(screen.getByLabelText('Share')).toHaveValue('4.5');
    expect(screen.getByText('%')).toHaveClass('unit-input__unit');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Weight unit' }), 'mt');
    expect(screen.getByRole('combobox', { name: 'Weight unit' })).toHaveValue('mt');
  });

  it('AC1: CalculatedField shows the live figure read-only and swaps to an input on Override', async () => {
    function Host() {
      const [over, setOver] = useState(false);
      const [value, setValue] = useState('10');
      return (
        <CalculatedField
          label="Dry weight"
          name="ndw"
          value="23,090.1"
          unit="kg"
          overridden={over}
          overrideValue={value}
          onOverrideValueChange={setValue}
          onOverride={() => setOver(true)}
          onRevert={() => setOver(false)}
        />
      );
    }
    render(<Host />);
    expect(screen.getByText('23,090.1')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Override' }));
    expect(screen.getByRole('textbox', { name: 'Dry weight' })).toHaveValue('10');
    await userEvent.click(screen.getByRole('button', { name: 'Use calculated value' }));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('AC1: ContextPanel holds cards with label/value pairs and a progress bar next to a form', () => {
    render(
      <RecordLayout
        aside={
          <ContextPanel label="Parent record">
            <ContextCard eyebrow="Delivery" title="DLV-1">
              <ContextList items={[{ label: 'Contract', value: 'PC-1' }]} />
              <ProgressBar label="Booked" value={25} max={100} />
            </ContextCard>
          </ContextPanel>
        }
      >
        <p>The form</p>
      </RecordLayout>
    );
    const panel = screen.getByRole('complementary', { name: 'Parent record' });
    expect(within(panel).getByText('DLV-1')).toBeInTheDocument();
    expect(within(panel).getByText('Contract')).toBeInTheDocument();
    expect(within(panel).getByRole('progressbar', { name: 'Booked' })).toHaveAttribute(
      'aria-valuenow',
      '25'
    );
    expect(screen.getByText('The form')).toBeInTheDocument();
  });

  it('AC8: formatDate shows 08 Dec 2026 for an ISO date or timestamp and never 08/12/2026', () => {
    expect(formatDate('2026-12-08')).toBe('08 Dec 2026');
    expect(formatDate('2026-12-08T23:30:00Z')).toBe('08 Dec 2026');
    expect(formatDate('2019-01-31')).toBe('31 Jan 2019');
    expect(formatDate('')).toBe('');
    expect(formatDate('2026-12-08')).not.toContain('/');
  });

  it('AC8: parseDisplayDate reads 08 Dec 2026 and ISO dates back and refuses days that do not exist', () => {
    expect(parseDisplayDate('08 Dec 2026')).toBe('2026-12-08');
    expect(parseDisplayDate('8 december 2026')).toBe('2026-12-08');
    expect(parseDisplayDate('2026-12-08')).toBe('2026-12-08');
    expect(parseDisplayDate('31 Feb 2026')).toBeNull();
    expect(parseDisplayDate('08/12/2026')).toBeNull();
  });

  it('AC8: DateField shows the date as 08 Dec 2026 and submits the ISO date', async () => {
    const onValue = vi.fn();
    const { container } = render(
      <DateField
        label="Delivery date"
        name="deliveryDate"
        defaultValue="2026-12-08"
        onValueChange={onValue}
      />
    );
    const input = screen.getByLabelText('Delivery date');
    expect(input).toHaveValue('08 Dec 2026');
    expect(container.querySelector('input[name="deliveryDate"]')).toHaveValue('2026-12-08');
    await userEvent.clear(input);
    await userEvent.type(input, '3 Jan 2027');
    expect(onValue).toHaveBeenLastCalledWith('2027-01-03');
    await userEvent.tab();
    expect(input).toHaveValue('03 Jan 2027');
    await userEvent.clear(input);
    await userEvent.type(input, 'soon');
    expect(screen.getByText('Enter a date such as 08 Dec 2026')).toBeInTheDocument();
    expect(container.querySelector('input[name="deliveryDate"]')).toHaveValue('');
  });

  it('AC1: formatNumber groups thousands without rounding', () => {
    expect(formatNumber('151625')).toBe('151,625');
    expect(formatNumber('23090.123456')).toBe('23,090.123456');
    expect(formatNumber(undefined)).toBe('—');
  });
});
