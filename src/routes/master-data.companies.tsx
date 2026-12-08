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
import { currencyOptions, effectiveReportingCurrency } from '../currencies/currencies';
import { stockValuationMethodOptions, type Company } from '../master-data/companies';
import { CompanyDetails } from '../master-data/CompanyDetails';
import { CardList } from '../ui/CardList';
import { Combobox } from '../ui/Combobox';
import { Field } from '../ui/Field';
import { Lock } from '../ui/Lock';
import { api } from '../web/api';

const valuationOptions = stockValuationMethodOptions.map((v) => ({ value: v, label: v }));

export const handle = { title: 'Companies · Hedgile' };

interface CompaniesResponse {
  companies: Company[];
  attachments: { id: string; objectId: string; filename: string }[];
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const editId = url.searchParams.get('edit');
  const [{ companies, attachments }, editing] = await Promise.all([
    api.get<CompaniesResponse>('/companies'),
    editId ? api.get<Company>(`/companies/${encodeURIComponent(editId)}`) : null,
  ]);
  return { companies, attachments, editing, creating: url.searchParams.has('new') };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, ...body } = values;
  const result = id
    ? await api.put(`/companies/${encodeURIComponent(id)}`, body)
    : await api.post('/companies', body);
  if (!result.ok) return { errors: result.errors };
  return redirect('/master-data/companies');
}

export default function Companies() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const { companies, attachments, editing, creating } = loaderData;
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  const busy = useNavigation().state === 'submitting';
  const showForm = creating || editing;

  return (
    <>
      <p className="breadcrumb">Master Data</p>
      <h1>Companies</h1>
      <p>
        <Link to="/master-data/plants">Plants and storage locations</Link>
      </p>
      <div className={showForm ? 'split' : undefined}>
        <CardList
          title="Companies"
          createTo="?new"
          createLabel="Create company"
          emptyText="No companies yet. Use the plus to add one, or drop a document on Laimon."
          items={companies.map((c) => ({
            id: c.id,
            title: c.name,
            subtitle:
              c.commercialName && c.commercialName !== c.name ? c.commercialName : undefined,
            details: (
              <CompanyDetails
                company={c}
                attachments={attachments.filter((a) => a.objectId === c.id)}
              />
            ),
            editTo: `?edit=${c.id}`,
          }))}
        />
        {showForm && (
          <Form method="post" className="panel-form" key={editing?.id ?? 'new'}>
            <h2>{editing ? `Edit ${editing.name}` : 'New company'}</h2>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <Field
              label="Name"
              name="name"
              defaultValue={editing?.name}
              error={errors.name}
              required
            />
            <Field
              label="Legal name"
              name="legalName"
              defaultValue={editing?.legalName}
              error={errors.legalName}
            />
            <Field
              label="Commercial name"
              name="commercialName"
              defaultValue={editing?.commercialName}
              error={errors.commercialName}
            />
            <fieldset className="form-group">
              <legend>Address</legend>
              <Field
                label="Address line 1"
                name="addressLine1"
                defaultValue={editing?.addressLine1}
                error={errors.addressLine1}
              />
              <Field
                label="Address line 2"
                name="addressLine2"
                defaultValue={editing?.addressLine2}
                error={errors.addressLine2}
              />
              <Field
                label="Postal code"
                name="postalCode"
                defaultValue={editing?.postalCode}
                error={errors.postalCode}
              />
              <Field label="City" name="city" defaultValue={editing?.city} error={errors.city} />
              <Field
                label="State or region"
                name="stateProvince"
                defaultValue={editing?.stateProvince}
                error={errors.stateProvince}
              />
              <Field
                label="Country (two letters)"
                name="country"
                defaultValue={editing?.country}
                error={errors.country}
                placeholder="HK"
              />
              {editing?.address && <input type="hidden" name="address" value={editing.address} />}
            </fieldset>
            <Field
              label="VAT number"
              name="vatNumber"
              defaultValue={editing?.vatNumber}
              error={errors.vatNumber}
            />
            <Field
              label="Registration number"
              name="registrationNumber"
              defaultValue={editing?.registrationNumber}
              error={errors.registrationNumber}
            />
            <Field
              label="Website"
              name="website"
              defaultValue={editing?.website}
              error={errors.website}
            />
            <fieldset className="form-group">
              <legend>Contact</legend>
              <Field
                label="Contact person"
                name="contactPerson"
                defaultValue={editing?.contactPerson}
                error={errors.contactPerson}
              />
              <Field
                label="Contact email"
                name="contactEmail"
                type="email"
                defaultValue={editing?.contactEmail}
                error={errors.contactEmail}
              />
              <Field
                label="Contact phone"
                name="contactPhone"
                defaultValue={editing?.contactPhone}
                error={errors.contactPhone}
              />
            </fieldset>
            <Combobox
              label="Stock valuation method"
              name="stockValuationMethod"
              options={valuationOptions}
              defaultValue={editing?.stockValuationMethod ?? undefined}
            />
            {errors.stockValuationMethod && (
              <p className="field__error">{errors.stockValuationMethod}</p>
            )}
            <div className="field">
              <span className="field__label">Base currency</span>
              <p className="inline-actions">
                {editing?.baseCurrency ?? 'USD'}
                <Link
                  to="/settings/currencies"
                  className="icon-link"
                  title="Base currency is set in Settings > Currencies"
                >
                  <Lock label="Base currency is set in Settings > Currencies" />
                </Link>
              </p>
            </div>
            <Combobox
              label="Reporting currency"
              name="reportingCurrency"
              options={currencyOptions}
              defaultValue={editing ? effectiveReportingCurrency(editing).code : undefined}
            />
            {errors.reportingCurrency && <p className="field__error">{errors.reportingCurrency}</p>}
            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                Save
              </button>
              <Link to="/master-data/companies" className="button">
                Cancel
              </Link>
            </div>
          </Form>
        )}
      </div>
    </>
  );
}
