import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { QualityStagesView } from '../quality/QualityStagesView';
import type { QualityStage } from '../quality/stages';
import { Field } from '../ui/Field';
import { api, type FieldErrors } from '../web/api';

export const handle = { title: 'Quality stages · Settings · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const { stages, isAdmin } = await api.get<{ stages: QualityStage[]; isAdmin: boolean }>(
    '/quality-stages'
  );
  const editId = url.searchParams.get('edit');
  const editing = editId ? (stages.find((s) => s.id === editId) ?? null) : null;
  if (editId && !editing) throw data('Not found', { status: 404 });
  return { stages, isAdmin, editing, adding: url.searchParams.has('new') };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const intent = form.get('intent');
  const id = form.get('id');
  const fields = {
    name: form.get('name'),
    description: form.get('description'),
    sortOrder: form.get('sortOrder'),
  };
  let result;
  if (intent === 'add') {
    result = await api.post('/quality-stages', { code: form.get('code'), ...fields });
  } else if (intent === 'edit' && typeof id === 'string') {
    result = await api.put(`/quality-stages/${encodeURIComponent(id)}`, fields);
  } else if ((intent === 'activate' || intent === 'deactivate') && typeof id === 'string') {
    result = await api.put(`/quality-stages/${encodeURIComponent(id)}/active`, {
      active: intent === 'activate',
    });
  } else {
    throw data('Unknown action', { status: 400 });
  }
  if (!result.ok) return { errors: result.errors };
  return redirect('/settings/quality-stages');
}

export default function QualityStages() {
  const { stages, isAdmin, editing, adding } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ errors: FieldErrors }>();
  const errors: Partial<Record<string, string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === 'submitting';

  return (
    <>
      <QualityStagesView stages={stages} isAdmin={isAdmin} busy={busy} error={errors.status} />
      <div className={editing || adding ? 'split' : undefined}>
        {isAdmin && adding && (
          <Form method="post" className="panel-form">
            <h2>Add a quality stage</h2>
            <p className="muted">New stages start active.</p>
            <input type="hidden" name="intent" value="add" />
            <Field label="Code" name="code" placeholder="TA" error={errors.code} required />
            <Field label="Name" name="name" error={errors.name} required />
            <Field label="Description" name="description" error={errors.description} />
            <Field label="Order" name="sortOrder" type="number" error={errors.sortOrder} />
            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                Add
              </button>
              <Link to="/settings/quality-stages" className="button">
                Cancel
              </Link>
            </div>
          </Form>
        )}
        {isAdmin && editing && (
          <Form method="post" className="panel-form" key={editing.id}>
            <h2>
              {editing.code} · {editing.name}
            </h2>
            <input type="hidden" name="intent" value="edit" />
            <input type="hidden" name="id" value={editing.id} />
            <Field
              label="Name"
              name="name"
              defaultValue={editing.name}
              error={errors.name}
              required
            />
            <Field
              label="Description"
              name="description"
              defaultValue={editing.description}
              error={errors.description}
            />
            <Field
              label="Order"
              name="sortOrder"
              type="number"
              defaultValue={String(editing.sortOrder)}
              error={errors.sortOrder}
            />
            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                Save
              </button>
              <Link to="/settings/quality-stages" className="button">
                Cancel
              </Link>
            </div>
          </Form>
        )}
      </div>
    </>
  );
}
