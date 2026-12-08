import { useLoaderData } from 'react-router';
import { LotForm } from '../deliveries/LotForm';
import { lotFormLoader, lotUpdateAction } from '../deliveries/route';

export const handle = { title: 'Lot · Hedgile' };

export const loader = lotFormLoader;
export const action = lotUpdateAction;

export default function EditLot() {
  return <LotForm {...useLoaderData<typeof loader>()} />;
}
