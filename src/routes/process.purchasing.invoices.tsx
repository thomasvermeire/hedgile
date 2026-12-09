import { useLoaderData } from 'react-router';
import { InvoicesList } from '../invoices/InvoicesList';
import type { InvoiceListRow } from '../invoices/reconcile';
import { api } from '../web/api';

export const handle = { title: 'Invoices · Hedgile' };

export async function loader() {
  return api.get<{ invoices: InvoiceListRow[] }>('/invoices/purchasing');
}

export default function PurchasingInvoices() {
  return <InvoicesList invoices={useLoaderData<typeof loader>().invoices} />;
}
