import { useLoaderData } from 'react-router';
import { LotForm } from '../deliveries/LotForm';
import { lotFormLoader, lotsAction } from '../deliveries/route';

export const handle = { title: 'New lot · Hedgile' };

export const loader = lotFormLoader;
export const action = lotsAction;

export default function NewLot() {
  return <LotForm {...useLoaderData<typeof loader>()} />;
}
