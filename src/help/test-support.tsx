import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';

/** Renders a component inside a memory router (the help menu navigates for tours). */
export function renderWithRouter(element: ReactNode, initialEntries = ['/']) {
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries });
  return render(<RouterProvider router={router} />);
}
