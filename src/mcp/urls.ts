/**
 * The addresses a person can open in Hedgile for a record Claude mentions (every record carries a
 * `url`). Paths follow the router (`src/web/router.tsx`); `baseUrl` is `https://<host>`.
 */
export type Side = 'purchase' | 'sales';

const sideSlug = (direction: Side) => (direction === 'purchase' ? 'purchasing' : 'sales');
const enc = encodeURIComponent;

export function urls(baseUrl: string) {
  const at = (path: string) => `${baseUrl}${path}`;
  return {
    contract: (direction: Side, id: string) =>
      at(`/process/${sideSlug(direction)}/contracts/${enc(id)}`),
    /** Call-offs, deliveries and lots are listed per side; the contract page shows them in full. */
    callOffs: (direction: Side) => at(`/process/${sideSlug(direction)}/call-offs`),
    deliveries: (direction: Side) => at(`/process/${sideSlug(direction)}/deliveries`),
    lot: (direction: Side, id: string) => at(`/process/${sideSlug(direction)}/lots?lot=${enc(id)}`),
    analyses: () => at('/process/quality/analysis'),
    partner: (role: 'vendor' | 'customer', id: string) =>
      at(`/master-data/${role === 'vendor' ? 'vendors' : 'customers'}?edit=${enc(id)}`),
    material: (id: string) => at(`/master-data/materials?edit=${enc(id)}`),
    company: (id: string) => at(`/master-data/companies?edit=${enc(id)}`),
    metalReference: (referenceId: string) => at(`/market-data/metals/${enc(referenceId)}`),
    metalReport: (runId: string) => at(`/process/hedging/reporting?run=${enc(runId)}`),
    /** The page where the person checks what Claude read, attaches the PDF and confirms. */
    draft: (id: string) => at(`/laimon/drafts/${enc(id)}`),
    valuationRuns: () => at('/process/hedging/valuation-run'),
  };
}
