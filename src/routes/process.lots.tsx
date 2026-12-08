import { useLoaderData } from 'react-router';
import { LotsPage } from '../deliveries/ProcessPages';
import { lotsAction, lotsLoader } from '../deliveries/route';

export const handle = { title: 'Lots · Hedgile' };

export const loader = lotsLoader;
export const action = lotsAction;

export default function Lots() {
  return <LotsPage {...useLoaderData<typeof loader>()} />;
}
