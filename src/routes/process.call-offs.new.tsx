import { useLoaderData } from 'react-router';
import { CallOffForm } from '../deliveries/CallOffPages';
import { callOffFormLoader, callOffsAction } from '../deliveries/route';

export const handle = { title: 'New call-off · Hedgile' };

export const loader = callOffFormLoader;
export const action = callOffsAction;

export default function NewCallOff() {
  return <CallOffForm {...useLoaderData<typeof loader>()} />;
}
