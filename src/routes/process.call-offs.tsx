import { useLoaderData } from 'react-router';
import { CallOffsPage } from '../deliveries/ProcessPages';
import { callOffsAction, callOffsLoader } from '../deliveries/route';

export const handle = { title: 'Call-offs · Hedgile' };

export const loader = callOffsLoader;
export const action = callOffsAction;

export default function CallOffs() {
  return <CallOffsPage {...useLoaderData<typeof loader>()} />;
}
