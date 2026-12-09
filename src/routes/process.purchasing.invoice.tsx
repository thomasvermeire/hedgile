import { data, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { InvoiceDetail } from '../invoices/InvoiceDetail';
import type { InvoiceReconciliation } from '../invoices/reconcile';
import { api } from '../web/api';

export const handle = { title: 'Invoice · Hedgile' };

export async function loader({ params }: LoaderFunctionArgs) {
  if (!params.invoiceId) throw data('Not found', { status: 404 });
  return api.get<InvoiceReconciliation>(
    `/invoices/${encodeURIComponent(params.invoiceId)}/reconciliation`
  );
}

export default function PurchasingInvoice() {
  return <InvoiceDetail rec={useLoaderData<typeof loader>()} />;
}
