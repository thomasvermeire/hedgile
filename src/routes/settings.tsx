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
import { ResetDemoSection } from '../demo/ResetDemoSection';
import type { Member } from '../settings/members';
import { CardList } from '../ui/CardList';
import { Combobox } from '../ui/Combobox';
import { Field } from '../ui/Field';
import { api, type FieldErrors } from '../web/api';

const currencyOptions = ['USD', 'EUR', 'GBP', 'CHF', 'CNY', 'JPY', 'IDR', 'AUD', 'CAD'].map(
  (c) => ({
    value: c,
    label: c,
  })
);
const roleOptions = [
  { value: 'user', label: 'User' },
  { value: 'admin', label: 'Admin' },
];

export const handle = { title: 'Settings · Hedgile' };

interface SettingsData {
  organisation: { name: string; baseCurrency: string };
  testMode: boolean;
  members: Member[];
  isAdmin: boolean;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const settings = await api.get<SettingsData>('/settings');
  const editId = url.searchParams.get('member');
  const editing = editId ? (settings.members.find((m) => m.id === editId) ?? null) : null;
  if (editId && !editing) throw data('Not found', { status: 404 });
  return { ...settings, editing, inviting: url.searchParams.has('invite') };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const intent = form.get('intent');
  const id = form.get('id');
  let result;
  if (intent === 'organisation') {
    result = await api.put('/settings/organisation', {
      name: form.get('name'),
      baseCurrency: form.get('baseCurrency'),
    });
  } else if (intent === 'test-mode') {
    result = await api.put('/settings/test-mode', { testMode: form.get('testMode') === 'on' });
  } else if (intent === 'invite') {
    result = await api.post('/settings/members', {
      email: form.get('email'),
      role: form.get('role'),
    });
  } else if (intent === 'role' && typeof id === 'string') {
    result = await api.patch(`/settings/members/${encodeURIComponent(id)}`, {
      role: form.get('role'),
    });
  } else if (intent === 'remove' && typeof id === 'string') {
    result = await api.del(`/settings/members/${encodeURIComponent(id)}`);
  } else if (intent === 'reset-demo') {
    const reset = await api.post('/settings/reset-demo', {});
    // No redirect: the dialog closes on this answer (a redirect to the same page kept it open).
    return reset.ok ? { resetDone: true as const } : { errors: reset.errors };
  } else {
    throw data('Unknown action', { status: 400 });
  }
  if (!result.ok) return { errors: result.errors };
  return redirect('/settings');
}

export default function Settings() {
  const { organisation, testMode, members, isAdmin, editing, inviting } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<{ errors?: FieldErrors; resetDone?: true }>();
  const errors: Partial<Record<string, string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === 'submitting';

  return (
    <>
      <h1>Settings</h1>
      <section className="panel-form">
        <h2>Organisation</h2>
        <Form method="post">
          <input type="hidden" name="intent" value="organisation" />
          <fieldset disabled={!isAdmin || busy}>
            <Field
              label="Name"
              name="name"
              defaultValue={organisation.name}
              error={errors.name}
              required
            />
            <Combobox
              label="Base currency"
              name="baseCurrency"
              options={currencyOptions}
              defaultValue={organisation.baseCurrency}
              required
            />
            {errors.baseCurrency && <p className="field__error">{errors.baseCurrency}</p>}
            {isAdmin && (
              <div className="form-actions">
                <button type="submit" className="button button--primary">
                  Save
                </button>
              </div>
            )}
          </fieldset>
        </Form>
        <Form method="post">
          <input type="hidden" name="intent" value="test-mode" />
          <fieldset disabled={!isAdmin || busy}>
            <label className="switch">
              <input type="checkbox" name="testMode" defaultChecked={testMode} role="switch" />
              Test mode
            </label>
            <p className="muted">
              In test mode, posting dates may be in the future. Leave it off for real bookkeeping.
            </p>
            {isAdmin && (
              <div className="form-actions">
                <button type="submit" className="button">
                  Save test mode
                </button>
              </div>
            )}
          </fieldset>
        </Form>
      </section>

      {isAdmin && (
        <ResetDemoSection
          busy={busy}
          answer={actionData}
          done={actionData?.resetDone === true}
          error={errors.resetDemo}
        />
      )}

      <div className={editing || inviting ? 'split' : undefined}>
        <CardList
          title="Members"
          createTo={isAdmin ? '?invite' : undefined}
          createLabel="Invite member"
          items={members.map((m) => ({
            id: m.id,
            title: m.name ?? m.email,
            subtitle: `${m.email} · ${m.role}${m.invited ? ' · invited' : ''}`,
            editTo: isAdmin ? `?member=${m.id}` : undefined,
          }))}
        />
        {isAdmin && inviting && (
          <Form method="post" className="panel-form">
            <h2>Invite a member</h2>
            <p className="muted">
              Give their email and role. They sign in with LaimonID using that email, and the
              invitation is claimed on their first sign-in.
            </p>
            <input type="hidden" name="intent" value="invite" />
            <Field label="Email" name="email" type="email" error={errors.email} required />
            <Combobox label="Role" name="role" options={roleOptions} defaultValue="user" required />
            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                Invite
              </button>
              <Link to="/settings" className="button">
                Cancel
              </Link>
            </div>
          </Form>
        )}
        {isAdmin && editing && (
          <div key={editing.id}>
            <Form method="post" className="panel-form">
              <h2>{editing.name ?? editing.email}</h2>
              <input type="hidden" name="intent" value="role" />
              <input type="hidden" name="id" value={editing.id} />
              <Combobox
                label="Role"
                name="role"
                options={roleOptions}
                defaultValue={editing.role}
                required
              />
              {errors.role && <p className="field__error">{errors.role}</p>}
              <div className="form-actions">
                <button type="submit" className="button button--primary" disabled={busy}>
                  Save
                </button>
                <Link to="/settings" className="button">
                  Cancel
                </Link>
              </div>
            </Form>
            <Form method="post" className="panel-form">
              <h2>{editing.invited ? 'Withdraw invitation' : 'Remove member'}</h2>
              <p className="muted">
                {editing.invited
                  ? 'They will no longer be able to claim this invitation.'
                  : 'They lose access to this organisation.'}
              </p>
              <input type="hidden" name="intent" value="remove" />
              <input type="hidden" name="id" value={editing.id} />
              <div className="form-actions">
                <button type="submit" className="button" disabled={busy}>
                  {editing.invited ? 'Withdraw' : 'Remove'}
                </button>
              </div>
            </Form>
          </div>
        )}
      </div>
    </>
  );
}
