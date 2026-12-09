import { useLoaderData } from 'react-router';
import { AnalysisForm } from '../quality/QualityPages';
import { analysesAction, analysisFormLoader } from '../quality/route';

export const handle = { title: 'New analysis · Hedgile' };

export const loader = analysisFormLoader;
export const action = analysesAction;

export default function NewAnalyses() {
  return <AnalysisForm {...useLoaderData<typeof loader>()} />;
}
