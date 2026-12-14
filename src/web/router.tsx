import {
  createBrowserRouter,
  type ActionFunction,
  type LoaderFunction,
  type RouteObject,
} from 'react-router';
import type { ComponentType } from 'react';
import { Root, RootErrorBoundary, RootHydrateFallback } from './root';

/** What every page module in src/routes may export. */
interface PageModule {
  default: ComponentType;
  loader?: LoaderFunction;
  action?: ActionFunction;
  ErrorBoundary?: ComponentType;
  handle?: unknown;
}

/** A route whose page module is loaded on demand (one chunk per page). */
function page(load: () => Promise<PageModule>): Pick<RouteObject, 'lazy'> {
  return {
    lazy: async () => {
      const { default: Component, loader, action, ErrorBoundary, handle } = await load();
      return { Component, loader, action, ErrorBoundary, handle };
    },
  };
}

export const routes: RouteObject[] = [
  {
    path: '/',
    Component: Root,
    ErrorBoundary: RootErrorBoundary,
    HydrateFallback: RootHydrateFallback,
    children: [
      // Signed-out page: outside the app shell (no session needed)
      { path: 'auth/signed-out', ...page(() => import('../routes/auth.signed-out')) },

      // Signed in: the app shell (menu + Laimon panel) around every page
      {
        ...page(() => import('../routes/app-layout')),
        children: [
          { index: true, ...page(() => import('../routes/home')) },
          {
            path: 'settings',
            ...page(() => import('../routes/settings-layout')),
            children: [
              { index: true, ...page(() => import('../routes/settings')) },
              { path: 'books', ...page(() => import('../routes/settings.books')) },
              { path: 'markets', ...page(() => import('../routes/settings.markets')) },
              { path: 'calendars', ...page(() => import('../routes/settings.calendars')) },
              { path: 'currencies', ...page(() => import('../routes/settings.currencies')) },
              { path: 'units', ...page(() => import('../routes/settings.units')) },
              {
                path: 'quality-stages',
                ...page(() => import('../routes/settings.quality-stages')),
              },
              { path: 'parameters', ...page(() => import('../routes/settings.parameters')) },
              {
                path: 'document-reading',
                ...page(() => import('../routes/settings.document-reading')),
              },
              { path: 'architecture', ...page(() => import('../routes/settings.architecture')) },
              { path: 'connections', ...page(() => import('../routes/settings.connections')) },
              { path: 'ledgers', ...page(() => import('../routes/settings.ledgers')) },
              { path: 'valuation', ...page(() => import('../routes/settings.valuation')) },
              { path: 'access', ...page(() => import('../routes/settings.access')) },
              { path: 'integrations', ...page(() => import('../routes/settings.integrations')) },
              {
                path: 'recent-changes',
                ...page(() => import('../routes/settings.recent-changes')),
              },
            ],
          },
          { path: 'account', ...page(() => import('../routes/account')) },
          { path: 'claude', ...page(() => import('../routes/claude')) },
          {
            path: 'master-data/companies',
            ...page(() => import('../routes/master-data.companies')),
          },
          {
            path: 'master-data/companies/new',
            ...page(() => import('../routes/master-data.company')),
          },
          {
            path: 'master-data/companies/:companyId',
            ...page(() => import('../routes/master-data.company')),
          },
          {
            path: 'master-data/plants',
            ...page(() => import('../routes/master-data.plants')),
          },
          {
            path: 'master-data/plants/new',
            ...page(() => import('../routes/master-data.plant')),
          },
          {
            path: 'master-data/plants/:plantId',
            ...page(() => import('../routes/master-data.plant')),
          },
          {
            path: 'master-data/plants/:plantId/locations/new',
            ...page(() => import('../routes/master-data.plant-location')),
          },
          {
            path: 'master-data/plants/:plantId/locations/:locationId',
            ...page(() => import('../routes/master-data.plant-location')),
          },
          {
            path: 'master-data/materials',
            ...page(() => import('../routes/master-data.materials')),
          },
          {
            path: 'master-data/materials/new',
            ...page(() => import('../routes/master-data.material')),
          },
          {
            path: 'master-data/materials/:materialId',
            ...page(() => import('../routes/master-data.material')),
          },
          {
            path: 'master-data/vendors',
            ...page(() => import('../routes/master-data.vendors')),
          },
          {
            path: 'master-data/vendors/new',
            ...page(() => import('../routes/master-data.vendor')),
          },
          {
            path: 'master-data/vendors/:partnerId',
            ...page(() => import('../routes/master-data.vendor')),
          },
          {
            path: 'master-data/customers',
            ...page(() => import('../routes/master-data.customers')),
          },
          {
            path: 'master-data/customers/new',
            ...page(() => import('../routes/master-data.customer')),
          },
          {
            path: 'master-data/customers/:partnerId',
            ...page(() => import('../routes/master-data.customer')),
          },
          {
            path: 'market-data/metals/:referenceId',
            ...page(() => import('../routes/market-data.metal')),
          },
          {
            path: 'process/purchasing/contracts',
            ...page(() => import('../routes/process.purchasing.contracts')),
          },
          {
            path: 'process/sales/contracts',
            ...page(() => import('../routes/process.sales.contracts')),
          },
          { path: 'process/:side/call-offs', ...page(() => import('../routes/process.call-offs')) },
          {
            path: 'process/:side/call-offs/new',
            ...page(() => import('../routes/process.call-offs.new')),
          },
          {
            path: 'process/:side/deliveries',
            ...page(() => import('../routes/process.deliveries')),
          },
          {
            path: 'process/:side/deliveries/new',
            ...page(() => import('../routes/process.deliveries.new')),
          },
          {
            path: 'process/purchasing/inbound-delivery',
            ...page(() => import('../routes/process.deliveries')),
          },
          {
            path: 'process/purchasing/inbound-delivery/new',
            ...page(() => import('../routes/process.deliveries.new')),
          },
          {
            path: 'process/:side/deliveries/:deliveryId',
            ...page(() => import('../routes/process.delivery')),
          },
          {
            path: 'process/purchasing/inbound-delivery/:deliveryId',
            ...page(() => import('../routes/process.delivery')),
          },
          {
            path: 'process/purchasing/invoices',
            ...page(() => import('../routes/process.purchasing.invoices')),
          },
          {
            path: 'process/purchasing/invoices/:invoiceId',
            ...page(() => import('../routes/process.purchasing.invoice')),
          },
          { path: 'process/:side/lots', ...page(() => import('../routes/process.lots')) },
          { path: 'process/:side/lots/new', ...page(() => import('../routes/process.lots.new')) },
          { path: 'process/:side/lots/:lotId', ...page(() => import('../routes/process.lot')) },
          {
            path: 'process/quality/inspection-lots',
            ...page(() => import('../routes/process.quality.inspection-lots')),
          },
          {
            path: 'process/quality/inspection-lots/new',
            ...page(() => import('../routes/process.quality.inspection-lots.new')),
          },
          {
            path: 'process/quality/analysis',
            ...page(() => import('../routes/process.quality.analysis')),
          },
          {
            path: 'process/quality/analysis/new',
            ...page(() => import('../routes/process.quality.analysis.new')),
          },
          {
            path: 'process/quality/certificates-of-analysis',
            ...page(() => import('../routes/process.quality.certificates')),
          },
          {
            path: 'process/quality/certificates-of-analysis/new',
            ...page(() => import('../routes/process.quality.certificates.new')),
          },
          {
            path: 'process/:side/contracts/new',
            ...page(() => import('../routes/process.contract.new')),
          },
          {
            path: 'process/:side/contracts/:contractId',
            ...page(() => import('../routes/process.contract')),
          },
          {
            path: 'process/hedging/valuation-run',
            ...page(() => import('../routes/process.hedging.valuation-run')),
          },
          {
            path: 'process/hedging/valuation-run/compare',
            ...page(() => import('../routes/process.hedging.valuation-run.compare')),
          },
          {
            path: 'process/hedging/strategic-inventory',
            ...page(() => import('../routes/process.hedging.strategic-inventory')),
          },
          {
            path: 'process/hedging/reporting',
            ...page(() => import('../routes/process.hedging.reporting')),
          },
          { path: 'process/hedging', ...page(() => import('../routes/process.hedging')) },
          { path: 'laimon/documents/new', ...page(() => import('../routes/laimon.documents-new')) },
          { path: 'laimon/drafts/:draftId', ...page(() => import('../routes/laimon.draft')) },
          {
            path: 'laimon/sales-drafts/:draftId',
            ...page(() => import('../routes/laimon.sales-draft')),
          },
          { path: 'releases', ...page(() => import('../routes/releases')) },
          { path: '*', ...page(() => import('../routes/module-placeholder')) },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
