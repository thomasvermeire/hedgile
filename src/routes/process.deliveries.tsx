import { useLoaderData } from 'react-router';
import { DeliveriesList } from '../deliveries/DeliveryPages';
import { deliveriesLoader } from '../deliveries/route';

export const handle = { title: 'Deliveries · Hedgile' };

export const loader = deliveriesLoader;

export default function Deliveries() {
  return <DeliveriesList {...useLoaderData<typeof loader>()} />;
}
