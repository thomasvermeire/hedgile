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
import { uomOptions } from '../books/lists';
import type { AnalysisLine, Material, MaterialDetail } from '../master-data/materials';
import { TypicalAnalysis } from '../master-data/TypicalAnalysis';
import { TypicalAnalysisEditor } from '../master-data/TypicalAnalysisEditor';
import { Lock } from '../ui/Lock';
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
    api.get<{ materials: (Material & { typicalAnalysis: AnalysisLine[] })[] }>('/materials'),
    editId ? api.get<MaterialDetail>(`/materials/${encodeURIComponent(editId)}`) : null,
  ]);
  return { materials, editing, creating: url.searchParams.has('new') };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, payableMetals, typicalAnalysis, ...rest } = values;
  const body = {
    ...rest,
    payableMetals: (payableMetals ?? '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((symbol) => symbol.charAt(0).toUpperCase() + symbol.slice(1).toLowerCase()),
    typicalAnalysis: parseLines(typicalAnalysis),
  };
  const result = id
    ? await api.put(`/materials/${encodeURIComponent(id)}`, body)
    : await api.post('/materials', body);
  if (!result.ok) return { errors: result.errors };
  return redirect('/master-data/materials');
}

function parseLines(json: string | undefined): unknown[] {
  try {
    const parsed: unknown = JSON.parse(json ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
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
            details: <TypicalAnalysis lines={m.typicalAnalysis} />,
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
            <Field
              label="Internal number"
              name="internalNumber"
              defaultValue={editing?.internalNumber}
              error={errors.internalNumber}
              placeholder="M-0001"
            />
            <Field
              label="Product family"
              name="productFamily"
              defaultValue={editing?.productFamily}
              placeholder="Ni"
            />
            <Field
              label="Subgroup"
              name="subgroup"
              defaultValue={editing?.subgroup}
              placeholder="Int"
            />
            <Field
              label="Payable metals (symbols, separated by commas)"
              name="payableMetals"
              defaultValue={editing?.payableMetals.join(', ')}
              error={errors.payableMetals}
              placeholder="Ni, Co"
            />
            <TypicalAnalysisEditor
              initial={editing?.typicalAnalysis ?? []}
              error={errors.typicalAnalysis}
            />
            <Combobox
              label="Stock unit"
              name="stockUom"
              options={uomOptions}
              defaultValue={editing?.stockUom ?? 'kg'}
            />
            <Field
              label="Min stock"
              name="minStock"
              defaultValue={editing?.minStock}
              error={errors.minStock}
              placeholder="750000"
            />
            <Field
              label="Standard lead time (days)"
              name="leadTimeDays"
              defaultValue={editing?.leadTimeDays?.toString()}
              error={errors.leadTimeDays}
              placeholder="90"
            />
            <Field
              label="Min re-order"
              name="minReorder"
              defaultValue={editing?.minReorder}
              error={errors.minReorder}
              placeholder="750000"
            />
            <p>
              Dangerous goods <Lock label="Dangerous goods is not available yet" />
            </p>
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
