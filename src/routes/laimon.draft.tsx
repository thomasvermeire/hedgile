import { Bot } from 'lucide-react';
import { data, Form, redirect, useActionData, useLoaderData, useNavigation } from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { confidenceLevel, type DraftFields } from '../laimon/kinds';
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
  };
  kindLabel: string;
  fieldLabels: Record<string, string>;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<DraftPage> {
  return api.get<DraftPage>(`/laimon/drafts/${params.draftId ?? ''}`);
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
  const { draft, kindLabel, fieldLabels } = useLoaderData<DraftPage>();
  const actionData = useActionData<{ errors: Partial<Record<string, string>> }>();
  const errors: Partial<Record<string, string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === 'submitting';
  const open = draft.status === 'draft';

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
      {errors.form && <p className="field__error">{errors.form}</p>}
      <Form method="post" className="panel-form draft">
        <fieldset disabled={!open || busy}>
          {Object.entries(fieldLabels).map(([name, label]) => {
            const field = draft.fields[name];
            const level = confidenceLevel(field?.confidence ?? 0);
            return (
              <div key={name} className="draft__field">
                <Field label={label} name={name} defaultValue={field?.value} error={errors[name]} />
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
            <button type="submit" name="intent" value="confirm" className="button button--primary">
              Confirm and save
            </button>
            <button type="submit" name="intent" value="discard" className="button" formNoValidate>
              Discard
            </button>
          </div>
        </fieldset>
      </Form>
    </>
  );
}
