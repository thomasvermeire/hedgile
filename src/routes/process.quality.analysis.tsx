import { useLoaderData } from 'react-router';
import { AnalysesPage } from '../quality/QualityPages';
import { analysesAction, analysesLoader } from '../quality/route';

export const handle = { title: 'Analysis · Hedgile' };

export const loader = analysesLoader;
export const action = analysesAction;

export default function Analyses() {
  return <AnalysesPage {...useLoaderData<typeof loader>()} />;
}
