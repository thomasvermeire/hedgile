import { useLoaderData } from 'react-router';
import { DeliveriesPage } from '../deliveries/ProcessPages';
import { deliveriesAction, deliveriesLoader } from '../deliveries/route';

export const handle = { title: 'Deliveries · Hedgile' };

export const loader = deliveriesLoader;
export const action = deliveriesAction;

export default function Deliveries() {
  return <DeliveriesPage {...useLoaderData<typeof loader>()} />;
}
