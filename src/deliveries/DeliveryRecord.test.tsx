// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QualityStage } from '../quality/stages';
import { calculateDeclared, outturn, type DeclaredFigures } from './declared';
import { declaredBody } from './DeclaredSection';
import { DeliveryRecord } from './DeliveryPages';
import { delivery } from './lots-fixtures';

vi.mock('../web/api', () => ({ api: { post: vi.fn(), put: vi.fn(), get: vi.fn() } }));
afterEach(cleanup);

const stages: QualityStage[] = [
  { id: 'qs_ta', code: 'TA', name: 'Typical', description: null, status: 'active', sortOrder: 1 },
  {
    id: 'qs_pa',
    code: 'PA',
    name: 'Provisional',
    description: null,
    status: 'active',
    sortOrder: 2,
  },
];

const input = {
  quantity: '1826.872',
  unit: 'mt' as const,
  h2oPct: '48',
  assays: [
    { element: 'Ni', percentage: '38.7' },
    { element: 'Co', percentage: '2.5' },
  ],
};
const calculated = calculateDeclared(input, { Ni: 'mt', Co: 'lb' });
const declared: DeclaredFigures = {
  ...calculated,
  quantity: input.quantity,
  unit: 'mt',
  source: 'bill_of_lading',
  h2oPct: '48',
  stage: { id: 'qs_pa', code: 'PA', name: 'Provisional' },
};

function renderRecord(withLots: boolean) {
  const totals = withLots
    ? {
        deliveries: 1,
        lots: 2,
        nwwKg: '1800000',
        ndwKg: '954000',
        elements: [
          { element: 'Ni', kg: '370000' },
          { element: 'Co', kg: '23000' },
        ],
      }
    : { deliveries: 1, lots: 0, nwwKg: '0', ndwKg: '0', elements: [] };
  const element = (
    <DeliveryRecord
      direction="purchase"
      delivery={delivery({ declared })}
      totals={totals}
      outturn={outturn(declared, totals)}
      stages={stages}
    />
  );
  const path = '/process/purchasing/inbound-delivery/:deliveryId';
  const router = createMemoryRouter([{ path, element }], {
    initialEntries: ['/process/purchasing/inbound-delivery/dlv_1'],
  });
  return render(<RouterProvider router={router} />);
}

describe('Delivery page', () => {
  it('AC1 the delivery page shows and edits the declared weight, unit, source, H2O %, stage and assays with DMT and contained metal', () => {
    renderRecord(false);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Delivery PC000001/01/1');
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/process/purchasing/inbound-delivery'
    );
    expect(screen.getByLabelText('Declared wet weight (WMT)')).toHaveValue('1826.872');
    expect(screen.getByLabelText('Declared H2O %')).toHaveValue('48');
    expect(screen.getByLabelText('Source')).toHaveValue('bill_of_lading');
    expect(screen.getByLabelText('Quality stage of the assays')).toHaveValue('qs_pa');
    expect(screen.getByLabelText('DMT, calculated')).toHaveTextContent('949.97344 mt');
    const assays = within(screen.getByRole('table', { name: 'Declared assays' }));
    expect(assays.getByText('367.63972 mt')).toBeInTheDocument();
    expect(assays.getByText('52,358.32336 lb')).toBeInTheDocument();
    expect(
      screen.getByText(/No lots yet: the declared contained metal counts/)
    ).toBeInTheDocument();
  });

  it('AC4 once lots exist the page shows declared vs the sum of lots for WMT, DMT and each element, absolute and %', () => {
    renderRecord(true);
    const table = within(screen.getByRole('table', { name: 'Outturn: declared vs lots' }));
    const rows = table
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.textContent);
    expect(rows).toEqual([
      'WMTmt1,826.872001,800.00000-26.87200-1.47093 %',
      'DMTmt949.97344954.000004.026560.42386 %',
      'Nimt367.63972370.000002.360280.64201 %',
      'Colb52,358.3233650,706.32026-1,652.00310-3.15519 %',
    ]);
  });

  it('AC1 the form posts empty declared fields as null (unknown), never 0', () => {
    const form = new FormData();
    form.set('declaredQuantity', '');
    form.set('declaredUnit', 'mt');
    form.set('declaredH2oPct', '');
    form.set('declaredStageId', 'qs_pa');
    form.set('declaredAssay.0.element', '');
    form.set('declaredAssay.0.percentage', '');
    expect(declaredBody(form)).toEqual({
      declaredQuantity: null,
      declaredUnit: null,
      declaredSource: null,
      declaredH2oPct: null,
      declaredStageId: null,
      declaredAssays: [],
    });
  });
});
