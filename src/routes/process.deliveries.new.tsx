import { useLoaderData } from 'react-router';
import { DeliveryForm } from '../deliveries/DeliveryPages';
import { deliveriesAction, deliveryFormLoader } from '../deliveries/route';

export const handle = { title: 'New delivery · Hedgile' };

export const loader = deliveryFormLoader;
export const action = deliveriesAction;

export default function NewDelivery() {
  return <DeliveryForm {...useLoaderData<typeof loader>()} />;
}
