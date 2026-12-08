import { useLoaderData } from 'react-router';
import { LotsList } from '../deliveries/LotsList';
import { lotsLoader } from '../deliveries/route';

export const handle = { title: 'Lots · Hedgile' };

export const loader = lotsLoader;

export default function Lots() {
  return <LotsList {...useLoaderData<typeof loader>()} />;
}
