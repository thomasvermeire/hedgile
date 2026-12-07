import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import type { Material } from '../master-data/materials';
import { metalOptions } from '../master-data/metals';
import { CardList } from '../ui/CardList';
import { Combobox } from '../ui/Combobox';
import { Field } from '../ui/Field';
import { api } from '../web/api';

export const handle = { title: 'Materials · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const editId = url.searchParams.get('edit');
  const [{ materials }, editing] = await Promise.all([
    api.get<{ materials: Material[] }>('/materials'),
    editId ? api.get<Material>(`/materials/${encodeURIComponent(editId)}`) : null,
  ]);
  return { materials, editing, creating: url.searchParams.has('new') };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, ...body } = values;
  const result = id
    ? await api.put(`/materials/${encodeURIComponent(id)}`, body)
    : await api.post('/materials', body);
  if (!result.ok) return { errors: result.errors };
  return redirect('/master-data/materials');
}

export default function Materials() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const { materials, editing, creating } = loaderData;
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  const busy = useNavigation().state === 'submitting';
  const showForm = creating || editing;

  return (
    <>
      <p className="breadcrumb">Master Data</p>
      <h1>Materials</h1>
      <div className={showForm ? 'split' : undefined}>
        <CardList
          title="Materials"
          createTo="?new"
          createLabel="Create material"
          items={materials.map((m) => ({
            id: m.id,
            title: m.name,
            subtitle: `${m.code} · ${m.metal}`,
            editTo: `?edit=${m.id}`,
          }))}
        />
        {showForm && (
          <Form method="post" className="panel-form" key={editing?.id ?? 'new'}>
            <h2>{editing ? `Edit ${editing.name}` : 'New material'}</h2>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <Field
              label="Code"
              name="code"
              defaultValue={editing?.code}
              error={errors.code}
              required
            />
            <Field
              label="Name"
              name="name"
              defaultValue={editing?.name}
              error={errors.name}
              required
            />
            <Combobox
              label="Metal"
              name="metal"
              options={metalOptions}
              defaultValue={editing?.metal}
              placeholder="Type to search, e.g. kel"
              required
            />
            {errors.metal && <p className="field__error">{errors.metal}</p>}
            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                Save
              </button>
              <Link to="/master-data/materials" className="button">
                Cancel
              </Link>
            </div>
          </Form>
        )}
      </div>
    </>
  );
}
