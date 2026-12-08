// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { createMemoryRouter, RouterProvider, useLoaderData } from 'react-router';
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
    expect(screen.getByText(/\+ New certificate/)).toBeInTheDocument();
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
