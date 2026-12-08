// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { ActiveQuality } from '../quality/analysis';
import type { Lot } from './deliveries';
import { LotForm } from './LotForm';
import { callOffs, contracts, deliveries, locations, lot, lots } from './lots-fixtures';

afterEach(cleanup);

interface Posted {
  fields: Record<string, string>;
  intent: string;
}

/** The form on its own address; a save is caught by the route's action instead of reaching an API. */
function renderForm(
  props: { lot?: Lot | null; quality?: ActiveQuality | null; errors?: Record<string, string> } = {}
) {
  const posted: Posted[] = [];
  const editing = props.lot ?? null;
  const path = editing ? `/process/purchasing/lots/${editing.id}` : '/process/purchasing/lots/new';
  const router = createMemoryRouter(
    [
      {
        path,
        element: (
          <LotForm
            direction="purchase"
            lot={editing}
            lots={lots}
            deliveries={deliveries}
            callOffs={callOffs}
            contracts={contracts}
            locations={locations}
            quality={props.quality ?? null}
          />
        ),
        action: async ({ request }) => {
          const form = await request.formData();
          const fields: Record<string, string> = {};
          for (const [key, value] of form.entries())
            if (typeof value === 'string') fields[key] = value;
          posted.push({ fields, intent: fields.intent ?? '' });
          return props.errors ? { errors: props.errors } : null;
        },
      },
      { path: '/process/purchasing/lots', element: <h1>The list</h1> },
    ],
    { initialEntries: [path] }
  );
  return { router, posted, ...render(<RouterProvider router={router} />) };
}

const header = (container: HTMLElement) => container.querySelector('.page-header') as HTMLElement;

describe('Lot create / edit view', () => {
  it('AC3: the form is its own page: breadcrumb back to the list, no table of lots', () => {
    const { container } = renderForm();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Purchasing › Lots › New lot'
    );
    expect(screen.getByRole('link', { name: 'Lots' })).toHaveAttribute(
      'href',
      '/process/purchasing/lots'
    );
    expect(container.querySelector('table.data-table, .data-table')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New lot');
  });

  it('AC3: an existing lot opens the same form with its figures', () => {
    renderForm({ lot: lot() });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('PC000001/01/1/01');
    expect(screen.getByLabelText('NWW (wet weight)')).toHaveValue('25420');
    expect(screen.getByLabelText('H2O')).toHaveValue('8.2');
    expect(screen.getByLabelText('Delivery')).toHaveValue('PC000001/01/1');
    expect(screen.getByLabelText('Element, row 1')).toHaveValue('Ni');
    expect(screen.getByLabelText('% of NDW, row 1')).toHaveValue('1.85');
  });

  it('AC4: the fields are grouped into Origin & dates, Weights and Metal content', () => {
    renderForm();
    const origin = screen.getByRole('region', { name: 'Origin & dates' });
    expect(within(origin).getByLabelText('Delivery')).toBeInTheDocument();
    expect(within(origin).getByLabelText('Storage location')).toBeInTheDocument();
    expect(within(origin).getByLabelText('Delivery date')).toBeInTheDocument();
    expect(within(origin).getByLabelText('Posting date')).toBeInTheDocument();
    const weights = screen.getByRole('region', { name: 'Weights' });
    expect(within(weights).getByLabelText('NWW (wet weight)')).toBeInTheDocument();
    expect(within(weights).getByLabelText('H2O')).toBeInTheDocument();
    expect(within(weights).getByText('NDW (dry weight)')).toBeInTheDocument();
    const metal = screen.getByRole('region', { name: 'Metal content (% of NDW)' });
    expect(within(metal).getByRole('button', { name: '+ Add element' })).toBeInTheDocument();
  });

  it('AC4: Save lot, Save & add another and Cancel are in the header', () => {
    const { container } = renderForm();
    const head = within(header(container));
    expect(head.getByRole('button', { name: 'Save lot' })).toBeInTheDocument();
    expect(head.getByRole('button', { name: 'Save & add another' })).toBeInTheDocument();
    expect(head.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/process/purchasing/lots'
    );
  });

  it('AC4: Save lot sends the fields (dates as ISO) with the save intent; Save & add another with the add intent', async () => {
    const { container, posted } = renderForm();
    await userEvent.selectOptions(screen.getByLabelText('Delivery'), 'dlv_1');
    await userEvent.selectOptions(screen.getByLabelText('Storage location'), 'sloc_2');
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '25180');
    await userEvent.type(screen.getByLabelText('H2O'), '8.3');
    await userEvent.type(screen.getByLabelText('Element, row 1'), 'Ni');
    await userEvent.type(screen.getByLabelText('% of NDW, row 1'), '1.84');
    const delivered = screen.getByLabelText('Delivery date');
    await userEvent.clear(delivered);
    await userEvent.type(delivered, '8 Dec 2026');
    await userEvent.click(within(header(container)).getByRole('button', { name: 'Save lot' }));
    expect(posted).toHaveLength(1);
    expect(posted[0]?.intent).toBe('save');
    expect(posted[0]?.fields).toMatchObject({
      deliveryId: 'dlv_1',
      storageLocationId: 'sloc_2',
      nww: '25180',
      unit: 'kg',
      h2oPct: '8.3',
      deliveryDate: '2026-12-08',
      'element.0.element': 'Ni',
      'element.0.percentage': '1.84',
    });
    expect(posted[0]?.fields.ndw).toBeUndefined();
    await userEvent.click(
      within(header(container)).getByRole('button', { name: 'Save & add another' })
    );
    expect(posted[1]?.intent).toBe('add');
  });

  it('AC4: errors from the server show at their fields and in a summary', async () => {
    const { container } = renderForm({
      errors: { nww: 'Enter a number above 0', elements: 'Each element once per lot' },
    });
    await userEvent.click(within(header(container)).getByRole('button', { name: 'Save lot' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The lot was not saved');
    expect(screen.getByText('Enter a number above 0')).toBeInTheDocument();
    expect(screen.getByLabelText('NWW (wet weight)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Each element once per lot')).toBeInTheDocument();
  });

  it('AC5: NDW is calculated live as NWW × (1 − H2O %) and shown read-only', async () => {
    renderForm();
    const calculated = () => screen.getByLabelText('NDW (dry weight), calculated');
    expect(calculated()).toHaveTextContent('—');
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '25180');
    await userEvent.type(screen.getByLabelText('H2O'), '8.3');
    // 25180 x (1 - 0.083) = 23090.06
    expect(calculated()).toHaveTextContent('23,090.06');
    expect(screen.queryByRole('textbox', { name: 'NDW (dry weight)' })).toBeNull();
    await userEvent.clear(screen.getByLabelText('H2O'));
    await userEvent.type(screen.getByLabelText('H2O'), '10');
    expect(calculated()).toHaveTextContent('22,662');
  });

  it('AC5: the live NDW follows the unit of NWW (display only)', async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '10');
    await userEvent.type(screen.getByLabelText('H2O'), '12.5');
    await userEvent.selectOptions(screen.getByLabelText('NWW (wet weight) unit'), 'mt');
    expect(screen.getByLabelText('NDW (dry weight), calculated')).toHaveTextContent('8.75');
  });

  it('AC5: Override lets the user enter a different NDW, which is submitted; Use calculated value goes back', async () => {
    const { container, posted } = renderForm();
    await userEvent.selectOptions(screen.getByLabelText('Delivery'), 'dlv_1');
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '25180');
    await userEvent.type(screen.getByLabelText('H2O'), '8.3');
    await userEvent.click(screen.getByRole('button', { name: 'Override' }));
    const ndw = screen.getByRole('textbox', { name: 'NDW (dry weight)' });
    expect(ndw).toHaveValue('23090.06');
    await userEvent.clear(ndw);
    await userEvent.type(ndw, '23000');
    expect(screen.getByText('23,000 kg')).toBeInTheDocument(); // the context panel follows the override
    await userEvent.click(within(header(container)).getByRole('button', { name: 'Save lot' }));
    expect(posted[0]?.fields.ndw).toBe('23000');

    await userEvent.click(screen.getByRole('button', { name: 'Use calculated value' }));
    await userEvent.click(within(header(container)).getByRole('button', { name: 'Save lot' }));
    expect(posted[1]?.fields.ndw).toBeUndefined();
  });

  it('AC5: a lot saved with an overridden NDW opens overridden', () => {
    renderForm({ lot: lot({ ndwOverridden: true, ndwKg: '23000' }) });
    expect(screen.getByRole('textbox', { name: 'NDW (dry weight)' })).toHaveValue('23000');
    expect(screen.getByRole('button', { name: 'Use calculated value' })).toBeInTheDocument();
  });

  it('AC6: metal content is a list of element, % of NDW and calculated contained kg that can grow and shrink', async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '25180');
    await userEvent.type(screen.getByLabelText('H2O'), '8.3');
    await userEvent.type(screen.getByLabelText('Element, row 1'), 'Ni');
    await userEvent.type(screen.getByLabelText('% of NDW, row 1'), '1.84');
    // 23090.06 x 1.84 / 100 = 424.85710
    const metal = screen.getByRole('region', { name: 'Metal content (% of NDW)' });
    expect(within(metal).getByText('424.8571')).toBeInTheDocument();

    await userEvent.click(within(metal).getByRole('button', { name: '+ Add element' }));
    await userEvent.type(screen.getByLabelText('Element, row 2'), 'Co');
    await userEvent.type(screen.getByLabelText('% of NDW, row 2'), '0.12');
    expect(within(metal).getByText('27.70807')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Remove element, row 1' }));
    expect(screen.queryByLabelText('Element, row 2')).toBeNull();
    expect(screen.getByLabelText('Element, row 1')).toHaveValue('Co');
  });

  it('AC6: the source of the metal content is shown', () => {
    renderForm({
      lot: lot(),
      quality: {
        stage: { id: 'qs_pa', code: 'PA', name: 'Provisional analysis' },
        source: 'analysis',
        analysisId: 'ana_1',
        lines: [],
      },
    });
    expect(screen.getByText('Source: Provisional analysis (PA) of this lot')).toBeInTheDocument();
  });

  it('AC6: a new lot says its metal content is entered on the lot', () => {
    renderForm();
    expect(screen.getByText('Source: entered on this lot')).toBeInTheDocument();
  });

  it('AC7: the context panel shows the delivery with contract, call-off, vendor and material', async () => {
    renderForm();
    const panel = screen.getByRole('complementary', { name: 'Delivery context' });
    expect(within(panel).getByText(/Choose a delivery/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Delivery'), 'dlv_1');
    expect(within(panel).getByText('PC000001/01/1')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'PC000001' })).toHaveAttribute(
      'href',
      '/process/purchasing/contracts/con_1'
    );
    expect(within(panel).getByText('PC000001/01')).toBeInTheDocument();
    expect(within(panel).getByText('Vendor')).toBeInTheDocument();
    expect(within(panel).getByText('Acme Metals AG')).toBeInTheDocument();
    expect(within(panel).getByText('Ni-Co hydroxide (NiCo-H)')).toBeInTheDocument();
  });

  it('AC7: booked NWW including the current lot is compared with the call-off quantity and moves as NWW is typed', async () => {
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText('Delivery'), 'dlv_1');
    const panel = screen.getByRole('complementary', { name: 'Delivery context' });
    // Two lots are booked already: 25,420 + 24,980 kg of 100 mt.
    expect(within(panel).getByText('50,400 / 100,000 kg')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '25180');
    expect(within(panel).getByText('75,580 / 100,000 kg')).toBeInTheDocument();
    expect(within(panel).getByText('3 lots · 24,420 kg NWW still to receive')).toBeInTheDocument();
    expect(within(panel).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '76');
  });

  it('AC7: when editing, the lot is counted once, at its current figure', async () => {
    renderForm({ lot: lot() });
    const panel = screen.getByRole('complementary', { name: 'Delivery context' });
    expect(within(panel).getByText('50,400 / 100,000 kg')).toBeInTheDocument();
    const nww = screen.getByLabelText('NWW (wet weight)');
    await userEvent.clear(nww);
    await userEvent.type(nww, '30000');
    expect(within(panel).getByText('54,980 / 100,000 kg')).toBeInTheDocument();
  });

  it('AC7: the panel warns when the delivery goes over the call-off', async () => {
    renderForm();
    await userEvent.selectOptions(screen.getByLabelText('Delivery'), 'dlv_1');
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '60000');
    const panel = screen.getByRole('complementary', { name: 'Delivery context' });
    expect(
      within(panel).getByText('3 lots · over the call-off quantity by 10,400 kg NWW')
    ).toBeInTheDocument();
  });

  it('AC7: the panel also shows this lot with its contained metal', async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText('NWW (wet weight)'), '25180');
    await userEvent.type(screen.getByLabelText('H2O'), '8.3');
    await userEvent.type(screen.getByLabelText('Element, row 1'), 'Ni');
    await userEvent.type(screen.getByLabelText('% of NDW, row 1'), '1.84');
    const panel = screen.getByRole('complementary', { name: 'Delivery context' });
    expect(within(panel).getByText('Contained Ni')).toBeInTheDocument();
    expect(within(panel).getByText('424.8571 kg')).toBeInTheDocument();
  });

  it('AC8: the dates read 08 Dec 2026 on the form, never 08/12/2026', () => {
    const { container } = renderForm({ lot: lot() });
    expect(screen.getByLabelText('Delivery date')).toHaveValue('08 Dec 2026');
    expect(screen.getByLabelText('Posting date')).toHaveValue('08 Dec 2026');
    expect(container.querySelector('input[type="date"]')).toBeNull();
    expect(screen.getByLabelText('Delivery date').closest('form')?.textContent).not.toMatch(
      /\d{2}\/\d{2}\/\d{4}/
    );
  });

  it('AC4: the delivery and posting date of a saved lot are read-only, and still sent along', () => {
    const { container } = renderForm({ lot: lot() });
    expect(screen.getByLabelText('Delivery')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Posting date')).toHaveAttribute('readonly');
    expect(container.querySelector('input[type="hidden"][name="deliveryId"]')).toHaveValue('dlv_1');
  });
});
