import { useLoaderData } from 'react-router';
import { InspectionLotForm } from '../quality/QualityPages';
import { inspectionLotsAction, inspectionLotFormLoader } from '../quality/route';

export const handle = { title: 'New inspection lot · Hedgile' };

export const loader = inspectionLotFormLoader;
export const action = inspectionLotsAction;

export default function NewInspectionLots() {
  return <InspectionLotForm {...useLoaderData<typeof loader>()} />;
}
