import { useLoaderData } from 'react-router';
import { CertificateForm } from '../quality/QualityPages';
import { certificatesAction, certificateFormLoader } from '../quality/route';

export const handle = { title: 'New certificate · Hedgile' };

export const loader = certificateFormLoader;
export const action = certificatesAction;

export default function NewCertificates() {
  return <CertificateForm {...useLoaderData<typeof loader>()} />;
}
