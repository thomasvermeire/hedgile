// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { createMemoryRouter, redirect, RouterProvider, useLoaderData } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pageSizeKey } from '../ui/list-view';
import type { Analysis, Certificate, InspectionLot } from './analysis';
import {
  AnalysesList,
  AnalysisForm,
  CertificateForm,
  CertificatesList,
  InspectionLotForm,
  InspectionLotsList,
} from './QualityPages';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

function renderAt(element: React.ReactElement, url = '/') {
  const router = createMemoryRouter([{ path: '/', element }], { initialEntries: [url] });
  return render(<RouterProvider router={router} />);
}

function certificate(n: number): Certificate {
  const day = String((n % 28) + 1).padStart(2, '0');
  return {
    id: `c${n}`,
    contractId: 'k1',
    inspectionLotId: n % 2 === 0 ? 'i1' : 'i2',
    inspectionLotNumber: n % 2 === 0 ? 'IL000001' : 'IL000002',
    lotId: 'l1',
    lotNumber: 'L1',
    analysisId: null,
    number: `CE${String(n).padStart(6, '0')}`,
    kind: n % 3 === 0 ? 'COI' : 'COA',
    issuer: 'SGS',
    issuedDate: `2026-11-${day}`,
    externalNumber: null,
    systemDate: `2026-12-08T10:${String(n % 60).padStart(2, '0')}:00Z`,
    postingDate: `2026-11-${day}`,
  };
}

function inspectionLot(n: number): InspectionLot {
  const day = String((n % 28) + 1).padStart(2, '0');
  return {
    id: `il${n}`,
    contractId: 'k1',
    deliveryId: n % 2 === 0 ? 'd1' : 'd2',
    deliveryNumber: n % 2 === 0 ? 'D-1' : 'D-2',
    lotId: null,
    lotNumber: null,
    number: `IL${String(n).padStart(6, '0')}`,
    inspector: n % 2 === 0 ? 'SGS' : 'Intertek',
    inspectionDate: `2026-11-${day}`,
    externalNumber: null,
    systemDate: `2026-12-08T10:${String(n % 60).padStart(2, '0')}:00Z`,
    postingDate: `2026-11-${day}`,
  };
}

function analysis(n: number): Analysis {
  const day = String((n % 28) + 1).padStart(2, '0');
  return {
    id: `a${n}`,
    contractId: 'k1',
    lotId: n % 2 === 0 ? 'l1' : 'l2',
    lotNumber: n % 2 === 0 ? 'L1' : 'L2',
    stageId: 'st1',
    stageCode: 'FA',
    stageName: 'Final analysis',
    inspectionLotId: null,
    analysisDate: `2026-11-${day}`,
    systemDate: `2026-12-08T10:${String(n % 60).padStart(2, '0')}:00Z`,
    postingDate: `2026-11-${day}`,
    elements: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
  };
}

const bodyRows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

describe('Quality lists follow the list page standard', () => {
  it('AC6: Inspection lots, Analysis and Certificates have breadcrumb, count and a New button at the right', () => {
    const cases: [React.ReactElement, string, string, string][] = [
      [
        <InspectionLotsList key="i" inspectionLots={[inspectionLot(1)]} />,
        'Process › Quality › Inspection lots',
        'New inspection lot',
        '/process/quality/inspection-lots/new',
      ],
      [
        <AnalysesList key="a" analyses={[analysis(1)]} />,
        'Process › Quality › Analysis',
        'New analysis',
        '/process/quality/analysis/new',
      ],
      [
        <CertificatesList key="c" certificates={[certificate(1)]} />,
        'Process › Quality › Certificates of Analysis',
        'New certificate',
        '/process/quality/certificates-of-analysis/new',
      ],
    ];
    for (const [element, trail, label, href] of cases) {
      renderAt(element);
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(trail);
      const button = within(screen.getByRole('banner')).getByRole('link', { name: label });
      expect(button).toHaveAttribute('href', href);
      expect(button.closest('.page-header__action')).not.toBeNull();
      cleanup();
    }
  });

  it('AC6: each has a search box, key filters and a date range', () => {
    renderAt(<InspectionLotsList inspectionLots={[inspectionLot(1)]} />);
    let bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(within(bar).getByRole('combobox', { name: 'Delivery' })).toBeInTheDocument();
    expect(within(bar).getByRole('combobox', { name: 'Inspector' })).toBeInTheDocument();
    expect(within(bar).getByLabelText('Inspected from')).toBeInTheDocument();
    cleanup();
    renderAt(<AnalysesList analyses={[analysis(1)]} />);
    bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(within(bar).getByRole('combobox', { name: 'Lot' })).toBeInTheDocument();
    expect(within(bar).getByRole('combobox', { name: 'Stage' })).toBeInTheDocument();
    expect(within(bar).getByLabelText('Analysed to')).toBeInTheDocument();
    cleanup();
    renderAt(<CertificatesList certificates={[certificate(1)]} />);
    bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(within(bar).getByRole('searchbox', { name: 'Search certificates' })).toBeInTheDocument();
    expect(within(bar).getByRole('combobox', { name: 'Kind' })).toBeInTheDocument();
    expect(within(bar).getByRole('combobox', { name: 'Inspection lot' })).toBeInTheDocument();
    expect(within(bar).getByLabelText('Issued from')).toBeInTheDocument();
  });

  it('AC6: shows the 10 most recent first and the choice is remembered under its own key', async () => {
    const user = userEvent.setup();
    const all = Array.from({ length: 25 }, (_, n) => certificate(n));
    renderAt(<CertificatesList certificates={all} />);
    expect(bodyRows()).toHaveLength(10);
    expect(bodyRows()[0]).toHaveTextContent('CE000024');
    expect(screen.getByText('Showing the 10 most recent of 25')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show 10 more' }));
    expect(bodyRows()).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: '25' }));
    expect(window.localStorage.getItem(pageSizeKey('certificates'))).toBe('25');
    expect(window.localStorage.getItem(pageSizeKey('analyses'))).toBeNull();
  });

  it('AC6: filters narrow the rows and Clear filters resets them', async () => {
    const user = userEvent.setup();
    renderAt(
      <InspectionLotsList inspectionLots={Array.from({ length: 6 }, (_, n) => inspectionLot(n))} />
    );
    await user.selectOptions(screen.getByRole('combobox', { name: 'Inspector' }), 'Intertek');
    expect(bodyRows()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(bodyRows()).toHaveLength(6);
    cleanup();
    renderAt(<AnalysesList analyses={Array.from({ length: 4 }, (_, n) => analysis(n))} />);
    await user.type(screen.getByRole('searchbox'), 'L2');
    expect(bodyRows()).toHaveLength(2);
  });

  it('AC5: empty lists invite to create the first record, a filter with no match says so', async () => {
    const user = userEvent.setup();
    renderAt(<CertificatesList certificates={[]} />);
    expect(screen.getByText('No certificates yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create the first certificate' })).toHaveAttribute(
      'href',
      '/process/quality/certificates-of-analysis/new'
    );
    expect(screen.queryByRole('table')).toBeNull();
    cleanup();
    renderAt(<AnalysesList analyses={[]} />);
    expect(screen.getByRole('link', { name: 'Create the first analysis' })).toBeInTheDocument();
    cleanup();
    renderAt(<InspectionLotsList inspectionLots={[]} />);
    expect(
      screen.getByRole('link', { name: 'Create the first inspection lot' })
    ).toBeInTheDocument();
    cleanup();
    renderAt(<CertificatesList certificates={[certificate(1)]} />);
    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText(/No certificates match/)).toBeInTheDocument();
  });

  it('AC6: the create forms are their own pages with Cancel and Save in the header and no list', () => {
    const forms: [React.ReactElement, string, string, string, string][] = [
      [
        <InspectionLotForm key="i" deliveries={[]} lots={[]} />,
        'New inspection lot',
        'Save inspection lot',
        '/process/quality/inspection-lots',
        'Inspector',
      ],
      [
        <AnalysisForm key="a" lots={[]} inspectionLots={[]} stages={[]} />,
        'New analysis',
        'Save analysis',
        '/process/quality/analysis',
        'Analysis date',
      ],
      [
        <CertificateForm key="c" lots={[]} inspectionLots={[]} analyses={[]} />,
        'New certificate',
        'Save certificate',
        '/process/quality/certificates-of-analysis',
        'Issuer',
      ],
    ];
    for (const [element, title, save, list, field] of forms) {
      renderAt(element);
      const header = screen.getByRole('banner');
      expect(within(header).getByRole('heading', { level: 1 })).toHaveTextContent(title);
      expect(within(header).getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', list);
      const button = within(header).getByRole('button', { name: save });
      const form = document.getElementById(button.getAttribute('form') ?? '');
      expect(form).toContainElement(screen.getByLabelText(field));
      expect(screen.queryByRole('table')).toBeNull();
      cleanup();
    }
  });
});

describe('Quality pages breadcrumb', () => {
  it('AC1: Certificates of Analysis reads "Process › Quality"', () => {
    renderAt(<CertificatesList certificates={[]} />);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Quality › Certificates of Analysis'
    );
  });

  it('AC2: Inspection lots and Analysis show "Process › Quality" too', () => {
    renderAt(<InspectionLotsList inspectionLots={[]} />);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Quality › Inspection lots'
    );
    cleanup();
    renderAt(<AnalysesList analyses={[]} />);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Quality › Analysis'
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Analysis');
  });
});

const css = readFileSync('src/styles/app.css', 'utf8');

describe('Quality form controls', () => {
  it('AC1: selects share one rule with the text and date inputs (same height, font size, padding)', () => {
    const m = /(?:^|\n)((?:[^{}\n]+,\n)*[^{}\n]*select[^{}\n]*) \{([^}]*)\}/.exec(css);
    expect(m).not.toBeNull();
    const selectors = (m?.[1] ?? '').split(/,\s*/);
    expect(selectors).toContain('.field input');
    expect(selectors).toContain('.field select');
    const body = m?.[2] ?? '';
    expect(body).toContain('font: inherit');
    expect(body).toContain('padding: 8px 10px');
    expect(body).toContain('box-sizing: border-box');
  });

  it('AC2: the certificate form renders its selects like its inputs (label above, same .field structure)', () => {
    renderAt(<CertificateForm lots={[]} inspectionLots={[]} analyses={[]} />);
    const select = screen.getByLabelText('Kind');
    const input = screen.getByLabelText('Issuer');
    expect(select.closest('.field')).not.toBeNull();
    expect(input.closest('.field')).not.toBeNull();
    expect(select.parentElement?.className).toBe('field');
    expect(input.parentElement?.className).toBe('field');
    // the label is a sibling of the control, not a wrapper that shrinks its text
    expect(select.closest('label')).toBeNull();
    expect(select.tagName).toBe('SELECT');
    expect(input.tagName).toBe('INPUT');
  });
});

describe('Certificates loading state', () => {
  it('AC3: a loading message shows while the same page is reloading', async () => {
    let release: (() => void) | undefined;
    let calls = 0;
    function Page() {
      const data = useLoaderData() as { certificates: Certificate[] };
      return <CertificatesList certificates={data.certificates} />;
    }
    const router = createMemoryRouter([
      {
        path: '/',
        Component: Page,
        loader: async () => {
          calls += 1;
          if (calls > 1) await new Promise<void>((resolve) => (release = resolve));
          return { certificates: [] };
        },
      },
    ]);
    render(<RouterProvider router={router} />);
    await screen.findByText('No certificates yet');
    expect(screen.queryByRole('status')).toBeNull();
    await act(async () => {
      void router.navigate('/?page=2');
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Loading certificates');
    expect(screen.queryByText('No certificates yet')).toBeNull();
    await act(async () => release?.());
    await waitFor(() => expect(screen.getByText('No certificates yet')).toBeInTheDocument());
  });
});

describe('New certificate on its own page', () => {
  it('AC4: saving returns to the list and the new certificate appears in it', async () => {
    const user = userEvent.setup();
    const saved: Certificate[] = [];
    function List() {
      const data = useLoaderData() as { certificates: Certificate[] };
      return <CertificatesList certificates={data.certificates} />;
    }
    const router = createMemoryRouter(
      [
        { path: '/list', Component: List, loader: () => ({ certificates: [...saved] }) },
        {
          path: '/list/new',
          element: <CertificateForm lots={[]} inspectionLots={[]} analyses={[]} />,
          action: async ({ request }) => {
            const form = await request.formData();
            saved.push({ ...certificate(1), issuer: String(form.get('issuer')) });
            return redirect('/list');
          },
        },
      ],
      { initialEntries: ['/list/new'] }
    );
    render(<RouterProvider router={router} />);
    await user.type(await screen.findByLabelText('Issuer'), 'Bureau Veritas');
    await user.click(screen.getByRole('button', { name: 'Save certificate' }));
    expect(await screen.findByText('CE000001')).toBeInTheDocument();
    expect(screen.getByText('Bureau Veritas')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'New certificate' })).toBeNull();
  });
});

describe('New certificate field order', () => {
  function controls() {
    renderAt(<CertificateForm lots={[]} inspectionLots={[]} analyses={[]} />);
    const form = screen.getByRole('heading', { name: 'Certificate' }).closest('form');
    return Array.from(
      form?.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, button') ?? []
    );
  }

  it('AC1: Issuer comes directly after Kind', () => {
    const names = controls().map((el) => el.getAttribute('name'));
    expect(names.indexOf('issuer')).toBe(names.indexOf('kind') + 1);
    expect(names.slice(0, 5)).toEqual(['kind', 'issuer', 'inspectionLotId', 'lotId', 'analysisId']);
  });

  it('AC2: tab order follows the visual order (DOM order, no positive tabIndex)', () => {
    const els = controls();
    expect(els.every((el) => el.tabIndex <= 0)).toBe(true);
    expect(els.map((el) => el.getAttribute('name') ?? el.getAttribute('data-field'))).toEqual([
      'kind',
      'issuer',
      'inspectionLotId',
      'lotId',
      'analysisId',
      'issuedDate',
      'postingDate',
    ]);
  });
});
