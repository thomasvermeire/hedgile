import { useLoaderData } from 'react-router';
import { InspectionLotsPage } from '../quality/QualityPages';
import { inspectionLotsAction, inspectionLotsLoader } from '../quality/route';

export const handle = { title: 'Inspection lots · Hedgile' };

export const loader = inspectionLotsLoader;
export const action = inspectionLotsAction;

export default function InspectionLots() {
  return <InspectionLotsPage {...useLoaderData<typeof loader>()} />;
}
