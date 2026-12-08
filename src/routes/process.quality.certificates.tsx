import { useLoaderData } from 'react-router';
import { CertificatesPage } from '../quality/QualityPages';
import { certificatesAction, certificatesLoader } from '../quality/route';

export const handle = { title: 'Certificates of Analysis · Hedgile' };

export const loader = certificatesLoader;
export const action = certificatesAction;

export default function Certificates() {
  return <CertificatesPage {...useLoaderData<typeof loader>()} />;
}
