import { useLoaderData } from 'react-router';
import { DeliveryRecord } from '../deliveries/DeliveryPages';
import { deliveryRecordAction, deliveryRecordLoader } from '../deliveries/route';

export const handle = { title: 'Delivery · Hedgile' };

export const loader = deliveryRecordLoader;
export const action = deliveryRecordAction;

export default function DeliveryPage() {
  const data = useLoaderData<typeof loader>();
  return <DeliveryRecord key={data.delivery.id} {...data} />;
}
