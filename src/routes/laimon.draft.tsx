import { Bot } from 'lucide-react';
import {
  data,
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useRevalidator,
} from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { DraftFileDrop } from '../laimon/DraftFileDrop';
import { confidenceLevel, type DraftFields } from '../laimon/kinds';
import type { LinkResult } from '../linking/linking';
import { companyInput } from '../master-data/companies';
import { Field } from '../ui/Field';
import { parseForm } from '../utils/forms';
import { api } from '../web/api';

export const handle = { title: 'Check what Laimon read · Hedgile' };

interface DraftPage {
  draft: {
    id: string;
    kind: string;
    status: 'draft' | 'confirmed' | 'discarded';
    filename: string;
    fields: DraftFields;
    hasFile: boolean;
  };
  kindLabel: string;
  fieldLabels: Record<string, string>;
  /** Where Laimon would link a document (not for a company). */
  links: LinkResult | null;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<DraftPage> {
  const base = `/laimon/drafts/${params.draftId ?? ''}`;
  const page = await api.get<Omit<DraftPage, 'links'>>(base);
  if (page.draft.kind === 'company' || page.draft.kind === 'document')
    return { ...page, links: null };
  const found = await api.get<{ result: LinkResult }>(`${base}/links`);
  return { ...page, links: found.result };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const form = await request.formData();
  const base = `/laimon/drafts/${params.draftId ?? ''}`;
  if (form.get('intent') === 'discard') {
    const result = await api.post(`${base}/discard`);
    if (!result.ok) return data({ errors: result.errors }, { status: 400 });
    return redirect('/');
  }
  const parsed = parseForm(companyInput, form);
  if (!parsed.ok) return data({ errors: parsed.errors }, { status: 400 });
  const result = await api.post(`${base}/confirm`, parsed.data);
  if (!result.ok) return data({ errors: result.errors }, { status: 400 });
  return redirect('/master-data/companies');
}

export default function LaimonDraft() {
  const { draft, kindLabel, fieldLabels, links } = useLoaderData<DraftPage>();
  const revalidator = useRevalidator();
  const actionData = useActionData<{ errors: Partial<Record<string, string>> }>();
  const errors: Partial<Record<string, string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === 'submitting';
  const open = draft.status === 'draft';
  const isCompany = draft.kind === 'company';

  return (
    <>
      <p className="breadcrumb">
        <Bot aria-hidden="true" size={14} /> Laimon
      </p>
      <h1>Check what Laimon read</h1>
      <p className="muted">
        {kindLabel} · from <strong>{draft.filename}</strong>. Nothing is saved until you confirm.
      </p>
      {!open && <p className="notice">This draft was already {draft.status}.</p>}
      {draft.kind === 'document' && open && (
        <p className="notice">
          This document has not been read yet. Ask Claude, with the Hedgile connector on, to read
          document {draft.id} and draft it; the values then appear here.
        </p>
      )}
      {errors.form && <p className="field__error">{errors.form}</p>}
      {errors.file && <p className="field__error">{errors.file}</p>}
      {links && (
        <section className="panel-form" aria-label="Where this document belongs">
          <h2>{links.status === 'proposed' ? 'Laimon links it to' : links.question}</h2>
          {links.status === 'proposed' && (
            <p>
              Contract <strong>{links.contract.number}</strong>
              {links.contract.externalNumber ? ` (${links.contract.externalNumber})` : ''}
              {links.delivery ? `, delivery ${links.delivery.number}` : ''}
              {links.settles ? `, settling invoice ${links.settles.number}` : ''}
            </p>
          )}
          <ul>
            {links.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </section>
      )}
      <DraftFileDrop
        draftId={draft.id}
        hasFile={draft.hasFile}
        fileName={draft.filename}
        disabled={!open}
        onAttached={() => void revalidator.revalidate()}
      />
      <Form method="post" className="panel-form draft">
        <fieldset disabled={!open || busy}>
          {Object.entries(fieldLabels).map(([name, label]) => {
            const field = draft.fields[name];
            const level = confidenceLevel(field?.confidence ?? 0);
            return (
              <div key={name} className="draft__field">
                {isCompany ? (
                  <Field
                    label={label}
                    name={name}
                    defaultValue={field?.value}
                    error={errors[name]}
                  />
                ) : (
                  <p>
                    <strong>{label}</strong>
                    <br />
                    {field?.value ?? <span className="muted">not found</span>}
                  </p>
                )}
                <p className="draft__meta">
                  <span className={`confidence confidence--${level}`}>
                    {field?.value == null
                      ? 'not found'
                      : `${level} confidence (${Math.round((field?.confidence ?? 0) * 100)}%)`}
                  </span>
                  {field?.evidence && <span className="draft__evidence">“{field.evidence}”</span>}
                </p>
              </div>
            );
          })}
          <div className="form-actions">
            {isCompany && (
              <button
                type="submit"
                name="intent"
                value="confirm"
                className="button button--primary"
              >
                Confirm and save
              </button>
            )}
            <button type="submit" name="intent" value="discard" className="button" formNoValidate>
              Discard
            </button>
          </div>
        </fieldset>
      </Form>
    </>
  );
}
