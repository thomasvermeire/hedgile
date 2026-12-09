import { useLoaderData } from 'react-router';
import { CallOffsList } from '../deliveries/CallOffPages';
import { callOffsLoader } from '../deliveries/route';

export const handle = { title: 'Call-offs · Hedgile' };

export const loader = callOffsLoader;

export default function CallOffs() {
  return <CallOffsList {...useLoaderData<typeof loader>()} />;
}
