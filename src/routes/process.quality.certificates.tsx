import { useLoaderData } from 'react-router';
import { CertificatesList } from '../quality/QualityPages';
import { certificatesListLoader } from '../quality/route';

export const handle = { title: 'Certificates of Analysis · Hedgile' };

export const loader = certificatesListLoader;

export default function Certificates() {
  return <CertificatesList {...useLoaderData<typeof loader>()} />;
}
