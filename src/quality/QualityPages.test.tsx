// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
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
