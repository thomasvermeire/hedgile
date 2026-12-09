import { useLoaderData } from 'react-router';
import { AnalysesList } from '../quality/QualityPages';
import { analysesListLoader } from '../quality/route';

export const handle = { title: 'Analysis · Hedgile' };

export const loader = analysesListLoader;

export default function Analyses() {
  return <AnalysesList {...useLoaderData<typeof loader>()} />;
}
