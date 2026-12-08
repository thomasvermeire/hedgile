import { data, useActionData, useLoaderData, type ActionFunctionArgs } from 'react-router';
import type { RoundingRules } from '../units/decimal';
import type { UnitChange, UnitRow } from '../units/inputs';
import { UnitsPage } from '../units/UnitsPage';
import { api } from '../web/api';

export const handle = { title: 'Units of measure · Settings · Hedgile' };

export async function loader() {
  return api.get<{
    units: UnitRow[];
    rounding: RoundingRules;
    changes: UnitChange[];
    isAdmin: boolean;
  }>('/units');
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const intent = form.get('intent');
  let result;
  if (intent === 'save-conversions') {
    const units: { code: string; factor: string }[] = [];
    for (const [key, value] of form.entries()) {
      if (key.startsWith('factor.') && typeof value === 'string') {
        units.push({ code: key.slice('factor.'.length), factor: value });
      }
    }
    result = await api.put('/units/conversions', { units });
  } else if (intent === 'add-unit') {
    result = await api.post('/units', {
      code: form.get('code'),
      name: form.get('name'),
      factor: form.get('factor'),
    });
  } else if (intent === 'save-rounding') {
    result = await api.put('/units/rounding', {
      valueDecimals: form.get('valueDecimals'),
      quantityDecimals: form.get('quantityDecimals'),
      tie: form.get('tie'),
    });
  } else {
    throw data('Unknown action', { status: 400 });
  }
  if (!result.ok) return { errors: result.errors };
  return { errors: {} };
}

export default function SettingsUnits() {
  const { units, rounding, changes, isAdmin } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ errors: Record<string, string> }>();
  return (
    <UnitsPage
      view={{ units, rounding }}
      changes={changes}
      isAdmin={isAdmin}
      errors={actionData?.errors ?? {}}
    />
  );
}
