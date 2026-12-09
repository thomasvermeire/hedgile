import { redirect, type LoaderFunctionArgs } from 'react-router';
import { PLANTS_URL } from '../master-data/CompanyPages';

/** Storage locations are edited on their plant's page now; old links land on its Storage locations. */
export function loader({ params }: LoaderFunctionArgs) {
  return redirect(`${PLANTS_URL}/${encodeURIComponent(params.plantId ?? '')}?tab=locations`);
}

export default function PlantLocationPage() {
  return null;
}
