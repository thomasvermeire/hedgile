import { useLoaderData, useRevalidator } from 'react-router';
import { ReadingRulesPage, type ReadingRulesView } from '../reading-rules/ReadingRulesPage';
import { api } from '../web/api';

export const handle = { title: 'Document reading · Settings · Hedgile' };

export async function loader() {
  return api.get<ReadingRulesView>('/reading-rules');
}

export default function DocumentReading() {
  const view = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  return <ReadingRulesPage {...view} onChanged={() => void revalidator.revalidate()} />;
}
