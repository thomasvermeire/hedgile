import { useLoaderData } from 'react-router';
import { InspectionLotsList } from '../quality/QualityPages';
import { inspectionLotsLoader } from '../quality/route';

export const handle = { title: 'Inspection lots · Hedgile' };

export const loader = inspectionLotsLoader;

export default function InspectionLots() {
  return <InspectionLotsList {...useLoaderData<typeof loader>()} />;
}
