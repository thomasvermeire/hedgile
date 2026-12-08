import type { Direction } from '../contracts/contracts';

/** `purchasing` and `sales` in the address are the two sides of the process. */
export function sideSlug(direction: Direction): 'purchasing' | 'sales' {
  return direction === 'purchase' ? 'purchasing' : 'sales';
}

/** "Purchasing" or "Sales", as the menu and the breadcrumb say it. */
export function sideTitle(direction: Direction): string {
  return direction === 'purchase' ? 'Purchasing' : 'Sales';
}

/** The list of lots (no tail), the new-lot form (`new`) or one lot (its id). */
export function lotsUrl(direction: Direction, tail?: string): string {
  return `/process/${sideSlug(direction)}/lots${tail ? `/${encodeURIComponent(tail)}` : ''}`;
}
