import { Form, Link, useActionData, useNavigation } from 'react-router';
import { CardList } from '../ui/CardList';
import { Field } from '../ui/Field';
import { partnerAddress, partnerRoleLabels, type Partner, type PartnerRole } from './partners';

interface PartnersPageProps {
  role: PartnerRole;
  partners: Partner[];
  editing: Partner | null;
  creating: boolean;
  errors?: Partial<Record<string, string>> | undefined;
}

/** Vendors and customers as cards with pencil and plus icons, with the form beside them. */
export function PartnersPage({
  role,
  partners,
  editing,
  creating,
  errors = {},
}: PartnersPageProps) {
  const labels = partnerRoleLabels[role];
  const base = `/master-data/${labels.plural.toLowerCase()}`;
  const busy = useNavigation().state === 'submitting';
  const showForm = creating || editing;
  return (
    <>
      <p className="breadcrumb">Master Data</p>
      <h1>{labels.plural}</h1>
      <div className={showForm ? 'split' : undefined}>
        <CardList
          title={labels.plural}
          createTo="?new"
          createLabel={`Create ${labels.singular}`}
          items={partners.map((p) => ({
            id: p.id,
            title: p.name,
            subtitle: p.number,
            details: (
              <>
                <p>{partnerAddress(p)}</p>
                {p.contactPerson && <p>Attn. {p.contactPerson}</p>}
              </>
            ),
            editTo: `?edit=${p.id}`,
          }))}
        />
        {showForm && (
          <Form method="post" className="panel-form" key={editing?.id ?? 'new'}>
            <h2>{editing ? `Edit ${editing.name}` : `New ${labels.singular}`}</h2>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <input type="hidden" name="role" value={role} />
            {editing && <p className="muted">Number {editing.number}</p>}
            <Field
              label="Name"
              name="name"
              defaultValue={editing?.name}
              error={errors.name}
              required
            />
            <Field
              label="Address line 1"
              name="addressLine1"
              defaultValue={editing?.addressLine1}
            />
            <Field
              label="Address line 2"
              name="addressLine2"
              defaultValue={editing?.addressLine2}
            />
            <Field label="Postal code" name="postalCode" defaultValue={editing?.postalCode} />
            <Field label="City" name="city" defaultValue={editing?.city} />
            <Field
              label="Country (two-letter code)"
              name="country"
              defaultValue={editing?.country}
              error={errors.country}
              placeholder="CH"
            />
            <Field
              label="Contact person"
              name="contactPerson"
              defaultValue={editing?.contactPerson}
            />
            <Field
              label="Contact email"
              name="contactEmail"
              type="email"
              defaultValue={editing?.contactEmail}
              error={errors.contactEmail}
            />
            <Field label="Contact phone" name="contactPhone" defaultValue={editing?.contactPhone} />
            <Field label="VAT number" name="vatNumber" defaultValue={editing?.vatNumber} />
            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                Save
              </button>
              <Link to={base} className="button">
                Cancel
              </Link>
            </div>
          </Form>
        )}
      </div>
    </>
  );
}

/** The `errors` of a route action's result, if it failed. */
export function actionErrors(
  data: ReturnType<typeof useActionData>
): Partial<Record<string, string>> | undefined {
  if (data && typeof data === 'object' && 'errors' in data) {
    return (data as { errors: Partial<Record<string, string>> }).errors;
  }
  return undefined;
}
