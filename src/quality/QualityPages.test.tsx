// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { createMemoryRouter, redirect, RouterProvider, useLoaderData } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Certificate } from './analysis';
import { AnalysesPage, CertificatesPage, InspectionLotsPage } from './QualityPages';

afterEach(cleanup);

function renderAt(element: React.ReactElement, url = '/') {
  const router = createMemoryRouter([{ path: '/', element }], { initialEntries: [url] });
  return render(<RouterProvider router={router} />);
}

describe('Quality pages breadcrumb', () => {
  it('AC1: Certificates of Analysis reads "Process / Quality"', () => {
    const { container } = renderAt(
      <CertificatesPage certificates={[]} lots={[]} inspectionLots={[]} analyses={[]} />
    );
    expect(container.querySelector('.breadcrumb')?.textContent).toBe('Process / Quality');
  });

  it('AC2: Inspection lots and Analysis show "Process / Quality" too', () => {
    const a = renderAt(<InspectionLotsPage inspectionLots={[]} deliveries={[]} lots={[]} />);
    expect(a.container.querySelector('.breadcrumb')?.textContent).toBe('Process / Quality');
    cleanup();
    const b = renderAt(<AnalysesPage analyses={[]} lots={[]} inspectionLots={[]} stages={[]} />);
    expect(b.container.querySelector('.breadcrumb')?.textContent).toBe('Process / Quality');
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
    renderAt(
      <CertificatesPage certificates={[]} lots={[]} inspectionLots={[]} analyses={[]} />,
      '/?new'
    );
    const select = screen.getByLabelText('Kind');
    const input = screen.getByLabelText('Issuer');
    expect(select.parentElement?.className).toBe('field');
    expect(input.parentElement?.className).toBe('field');
    // the label is a sibling of the control, not a wrapper that shrinks its text
    expect(select.closest('label')).toBeNull();
    expect(select.tagName).toBe('SELECT');
    expect(input.tagName).toBe('INPUT');
  });
});

describe('Certificates empty and loading states', () => {
  it('AC1: an empty list shows "No certificates yet"', () => {
    renderAt(<CertificatesPage certificates={[]} lots={[]} inspectionLots={[]} analyses={[]} />);
    expect(screen.getByText('No certificates yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC2: the empty message points to the "+ New certificate" button', () => {
    renderAt(<CertificatesPage certificates={[]} lots={[]} inspectionLots={[]} analyses={[]} />);
    expect(screen.getByText(/first one with the .+ New certificate/)).toBeInTheDocument();
  });

  it('AC3: a loading message shows while the page data is being fetched', async () => {
    let release: (() => void) | undefined;
    let calls = 0;
    function Page() {
      const data = useLoaderData() as { certificates: Certificate[] };
      return (
        <CertificatesPage
          certificates={data.certificates}
          lots={[]}
          inspectionLots={[]}
          analyses={[]}
        />
      );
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

describe('New certificate form on demand', () => {
  const empty = <CertificatesPage certificates={[]} lots={[]} inspectionLots={[]} analyses={[]} />;

  it('AC1: the page shows the list first, with a "+ New certificate" button and no form', () => {
    renderAt(empty);
    expect(screen.getByRole('button', { name: '+ New certificate' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'New certificate' })).toBeNull();
    expect(screen.queryByLabelText('Issuer')).toBeNull();
  });

  it('AC2: the button opens the form and Cancel closes it', async () => {
    const user = userEvent.setup();
    renderAt(empty);
    await user.click(screen.getByRole('button', { name: '+ New certificate' }));
    expect(screen.getByRole('heading', { name: 'New certificate' })).toBeInTheDocument();
    expect(screen.getByLabelText('Issuer')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: 'New certificate' })).toBeNull();
    expect(screen.getByRole('button', { name: '+ New certificate' })).toBeInTheDocument();
  });

  it('AC3: saving closes the form and the new certificate appears in the list', async () => {
    const user = userEvent.setup();
    const saved: Certificate[] = [];
    function Page() {
      const data = useLoaderData() as { certificates: Certificate[] };
      return (
        <CertificatesPage
          certificates={data.certificates}
          lots={[]}
          inspectionLots={[]}
          analyses={[]}
        />
      );
    }
    const router = createMemoryRouter(
      [
        {
          path: '/',
          Component: Page,
          loader: () => ({ certificates: [...saved] }),
          action: async ({ request }) => {
            const form = await request.formData();
            saved.push({
              id: 'c1',
              contractId: 'k1',
              inspectionLotId: 'i1',
              inspectionLotNumber: 'IL000001',
              lotId: 'l1',
              lotNumber: 'L1',
              analysisId: null,
              number: 'CE000001',
              kind: 'COA',
              issuer: String(form.get('issuer')),
              issuedDate: '2026-12-08',
              externalNumber: null,
              systemDate: '2026-12-08T10:00:00Z',
              postingDate: '2026-12-08',
            });
            return redirect('/');
          },
        },
      ],
      { initialEntries: ['/?new'] }
    );
    render(<RouterProvider router={router} />);
    await user.type(await screen.findByLabelText('Issuer'), 'SGS');
    await user.click(screen.getByRole('button', { name: 'Save certificate' }));
    expect(await screen.findByText('CE000001')).toBeInTheDocument();
    expect(screen.getByText('SGS')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'New certificate' })).toBeNull();
  });
});

describe('New certificate field order', () => {
  function controls() {
    renderAt(
      <CertificatesPage certificates={[]} lots={[]} inspectionLots={[]} analyses={[]} />,
      '/?new'
    );
    const form = screen.getByRole('heading', { name: 'New certificate' }).closest('form');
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
    expect(els.map((el) => el.getAttribute('name') ?? el.textContent)).toEqual([
      'kind',
      'issuer',
      'inspectionLotId',
      'lotId',
      'analysisId',
      'issuedDate',
      'postingDate',
      'Save certificate',
      'Cancel',
    ]);
  });
});
