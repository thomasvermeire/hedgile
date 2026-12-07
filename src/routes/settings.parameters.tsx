import {
  data,
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
} from 'react-router';
import type { ParameterChange } from '../parameters/registry';
import { Field } from '../ui/Field';
import { api, type FieldErrors } from '../web/api';

export const handle = { title: 'Parameters · Settings · Hedgile' };

interface ParameterView {
  key: string;
  label: string;
  description: string;
  unit: string;
  value: string;
  history: ParameterChange[];
}

export async function loader() {
  return api.get<{ parameters: ParameterView[]; isAdmin: boolean }>('/parameters');
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const key = form.get('key');
  if (typeof key !== 'string') throw data('Unknown parameter', { status: 400 });
  const result = await api.put(`/parameters/${encodeURIComponent(key)}`, {
    value: form.get('value') ?? '',
  });
  if (!result.ok) return { errors: result.errors };
  return redirect('/settings/parameters');
}

function who(change: { userName: string | null; userEmail: string | null }): string {
  return change.userName ?? change.userEmail ?? 'Unknown user';
}

export default function Parameters() {
  const { parameters, isAdmin } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ errors: FieldErrors }>();
  const errors: Partial<Record<string, string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === 'submitting';

  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Parameters</h1>
      {parameters.map((p) => (
        <section key={p.key} className="panel-form parameter" aria-label={p.label}>
          <h2>{p.label}</h2>
          <p className="muted">{p.description}</p>
          {isAdmin ? (
            <Form method="post">
              <input type="hidden" name="key" value={p.key} />
              <div className="parameter__value">
                <Field
                  label={`${p.label} (${p.unit})`}
                  name="value"
                  defaultValue={p.value}
                  error={errors[p.key]}
                  required
                />
                <span className="parameter__unit" aria-hidden="true">
                  {p.unit}
                </span>
              </div>
              <div className="form-actions">
                <button type="submit" className="button button--primary" disabled={busy}>
                  Save
                </button>
              </div>
            </Form>
          ) : (
            <p className="parameter__current">
              <strong>
                {p.value} {p.unit}
              </strong>{' '}
              <span className="muted">Only an admin can change this.</span>
            </p>
          )}
          <h3>History</h3>
          {p.history.length === 0 ? (
            <p className="muted">Not changed yet; the default applies.</p>
          ) : (
            <table className="parameter__history">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Who</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {p.history.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <time dateTime={c.at}>{c.at.slice(0, 16).replace('T', ' ')} UTC</time>
                    </td>
                    <td>{who(c)}</td>
                    <td>
                      {String(c.oldValue)} {p.unit} → {String(c.newValue)} {p.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}
    </>
  );
}
