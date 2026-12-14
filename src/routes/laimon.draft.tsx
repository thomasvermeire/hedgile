import { Bot } from 'lucide-react';
import { useState } from 'react';
import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  useRevalidator,
  useSearchParams,
} from 'react-router';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import type { ReferenceOption } from '../contracts/route';
import type { CallOff } from '../deliveries/deliveries';
import { confirmBody, formErrors, isContractKind, isDocumentKind } from '../laimon/confirm-form';
import {
  ConfirmDocumentFields,
  emptyOptions,
  type ConfirmOptions,
  type VendorMatch,
} from '../laimon/ConfirmDocumentFields';
import { ContractReview } from '../laimon/ContractReview';
import { InvoiceMoneyCard } from '../laimon/InvoiceMoneyCard';
import { DraftCorrections } from '../laimon/DraftCorrections';
import { InvoiceWeightsCard } from '../laimon/InvoiceWeightsCard';
import { DraftFileDrop } from '../laimon/DraftFileDrop';
import { confidenceLevel, type DraftFields } from '../laimon/kinds';
import { ReadingCompare } from '../laimon/ReadingCompare';
import type { Comparison, ReadingInfo } from '../laimon/readings';
import type { LinkResult } from '../linking/linking';
import { companyInput } from '../master-data/companies';
import type { Material } from '../master-data/materials';
import type { Partner } from '../partners/partners';
import type { QualityStage } from '../quality/stages';
import {
  RereadButton,
  rereadAfterReplace,
  type RereadStarted,
} from '../reading-rules/RereadButton';
import { RuleOffers } from '../reading-rules/RuleOffers';
import { TeachMe } from '../reading-rules/TeachMe';
import type { ReadingRule, RuleOffer } from '../reading-rules/rules';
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
  /** Every reading of the document, oldest first, and what the latest one changed. */
  readings: ReadingInfo[];
  comparison: Comparison | null;
  /** Where Laimon would link a document (not for a company). */
  links: LinkResult | null;
  /** What the confirm form's selects offer (documents only). */
  options: ConfirmOptions;
  /** The reading rules in force for this document (its kind, and its vendor's). */
  rules?: ReadingRule[];
  /** Which rule shaped each value (by field name). */
  fieldRules?: Record<string, { id: string; instruction: string }>;
  /** The one vendor of master data this document is from, when there is one. */
  vendor?: { id: string; name: string } | null;
  /** Laimon can read the document again here; otherwise Claude does. */
  laimonAvailable?: boolean;
  /** The hand edits that can be taught as rules. */
  offers?: RuleOffer[];
}

/** The pickers a document's confirm form needs, from the existing APIs. */
async function confirmOptions(kind: string, fields: DraftFields): Promise<ConfirmOptions> {
  if (kind === 'purchase_contract') {
    const vendor = fields.vendor?.value?.trim();
    const [{ partners }, { materials }, { references }, match] = await Promise.all([
      api.get<{ partners: Partner[] }>('/partners?role=vendor'),
      api.get<{ materials: Material[] }>('/materials'),
      api.get<{ references: ReferenceOption[] }>('/contracts/references'),
      vendor
        ? api.post<VendorMatch>('/laimon/partner-match', { role: 'vendor', name: vendor })
        : null,
    ]);
    return {
      ...emptyOptions,
      vendors: partners,
      materials,
      references,
      vendorMatch: match?.ok ? match.data : null,
    };
  }
  if (kind === 'sales_contract') {
    const customer = fields.customer?.value?.trim();
    const [{ partners }, { materials }, { references }, match] = await Promise.all([
      api.get<{ partners: Partner[] }>('/partners?role=customer'),
      api.get<{ materials: Material[] }>('/materials'),
      api.get<{ references: ReferenceOption[] }>('/contracts/references'),
      customer
        ? api.post<VendorMatch>('/laimon/partner-match', { role: 'customer', name: customer })
        : null,
    ]);
    return {
      ...emptyOptions,
      customers: partners,
      materials,
      references,
      customerMatch: match?.ok ? match.data : null,
    };
  }
  if (kind === 'provisional_invoice') {
    // A delivery created on confirm hangs under a call-off of the chosen contract.
    const { callOffs } = await api.get<{ callOffs: CallOff[] }>('/call-offs?direction=purchase');
    return { ...emptyOptions, callOffs };
  }
  if (kind === 'certificate_of_analysis') {
    const { stages } = await api.get<{ stages: QualityStage[] }>('/quality-stages');
    return { ...emptyOptions, stages: stages.filter((s) => s.status === 'active') };
  }
  return emptyOptions;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<DraftPage> {
  const base = `/laimon/drafts/${params.draftId ?? ''}`;
  const page = await api.get<Omit<DraftPage, 'links' | 'options' | 'offers'>>(base);
  const { kind, fields } = page.draft;
  const { offers } =
    kind === 'document'
      ? { offers: [] }
      : await api.get<{ offers: RuleOffer[] }>(`${base}/rule-offers`);
  if (!isDocumentKind(kind)) return { ...page, offers, links: null, options: emptyOptions };
  const options = await confirmOptions(kind, fields);
  // A contract is not linked to anything yet: its vendor (customer) is what Laimon matches (in the form).
  if (isContractKind(kind)) return { ...page, offers, links: null, options };
  const found = await api.get<{ result: LinkResult }>(`${base}/links`);
  return { ...page, offers, links: found.result, options };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const form = await request.formData();
  const base = `/laimon/drafts/${params.draftId ?? ''}`;
  if (form.get('intent') === 'discard') {
    const result = await api.post(`${base}/discard`);
    if (!result.ok) return data({ errors: result.errors }, { status: 400 });
    return redirect('/');
  }
  const kind = String(form.get('kind') ?? '');
  if (isDocumentKind(kind)) {
    const built = confirmBody(kind, form);
    if (!built.ok) return data({ errors: built.errors }, { status: 400 });
    const result = await api.post<{ redirectTo: string; ruleOffers?: number }>(
      `${base}/confirm`,
      built.body
    );
    if (!result.ok) return data({ errors: formErrors(kind, form, result.errors) }, { status: 400 });
    return afterConfirm(params.draftId ?? '', result.data);
  }
  const parsed = parseForm(companyInput, form);
  if (!parsed.ok) return data({ errors: parsed.errors }, { status: 400 });
  const result = await api.post<{ redirectTo: string; ruleOffers?: number }>(
    `${base}/confirm`,
    parsed.data
  );
  if (!result.ok) return data({ errors: result.errors }, { status: 400 });
  return afterConfirm(params.draftId ?? '', result.data);
}

/**
 * Where the person goes after confirming. With hand edits that could be taught as rules they stay on the
 * draft page, which lists them (nothing is saved without a yes); otherwise they open the created record.
 */
function afterConfirm(draftId: string, done: { redirectTo: string; ruleOffers?: number }) {
  if ((done.ruleOffers ?? 0) > 0) {
    const next = encodeURIComponent(done.redirectTo);
    return redirect(`/laimon/drafts/${encodeURIComponent(draftId)}?confirmed=1&next=${next}`);
  }
  return redirect(done.redirectTo);
}

export default function LaimonDraft() {
  const {
    draft,
    kindLabel,
    fieldLabels,
    links,
    options,
    readings,
    comparison,
    rules = [],
    fieldRules = {},
    vendor = null,
    laimonAvailable = false,
    offers = [],
  } = useLoaderData<DraftPage>();
  const [search] = useSearchParams();
  const next = search.get('next');
  const reload = () => void revalidator.revalidate();
  const revalidator = useRevalidator();
  // Kept here, not in the re-read panel: a new reading re-mounts the contract screen and the panel with it
  const [rereadStarted, setRereadStarted] = useState<RereadStarted | null>(null);
  const fileAttached = (result: Record<string, unknown>) => {
    const started = rereadAfterReplace(result, readings.length);
    if (started) setRereadStarted(started);
    reload();
  };
  const actionData = useActionData<{ errors: Partial<Record<string, string>> }>();
  const errors: Partial<Record<string, string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === 'submitting';
  const open = draft.status === 'draft';
  const isCompany = draft.kind === 'company';
  const documentKind = isDocumentKind(draft.kind) ? draft.kind : null;

  const teachMe = documentKind ? (
    <TeachMe draftId={draft.id} fieldLabels={fieldLabels} vendor={vendor} onSaved={reload} />
  ) : null;

  const readingTools = (
    <>
      <ReadingCompare
        draftId={draft.id}
        comparison={comparison}
        readings={readings}
        fieldLabels={fieldLabels}
        disabled={!open}
        onChanged={() => void revalidator.revalidate()}
      />
      {documentKind && (
        <>
          <RereadButton
            draftId={draft.id}
            readingCount={readings.length}
            laimonAvailable={laimonAvailable}
            disabled={!open}
            onChanged={reload}
            started={rereadStarted}
          />
          {rules.length > 0 && (
            <section className="panel-form rules-in-force" aria-label="Rules in force">
              <h2>Rules in force</h2>
              <ul>
                {rules.map((rule) => (
                  <li key={rule.id}>
                    {rule.instruction}
                    {rule.partnerName ? ` (only for ${rule.partnerName})` : ''}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <RuleOffers draftId={draft.id} offers={offers} vendor={vendor} onSaved={reload} />
          {/* A contract draft shows Teach me in the review screen's side column instead */}
          {draft.kind !== 'purchase_contract' && teachMe}
        </>
      )}
      {(draft.kind === 'provisional_invoice' || draft.kind === 'final_invoice') && (
        <InvoiceWeightsCard
          key={JSON.stringify(draft.fields)}
          draftId={draft.id}
          fields={draft.fields}
          disabled={!open}
          onSaved={reload}
        />
      )}
      <DraftCorrections
        draftId={draft.id}
        fields={draft.fields}
        fieldLabels={fieldLabels}
        disabled={!open}
        onSaved={() => void revalidator.revalidate()}
      />
    </>
  );

  const recordNotice = !open ? (
    <p className="notice">
      This draft was already {draft.status}.
      {search.get('confirmed') && next && next.startsWith('/') && !next.startsWith('//') && (
        <>
          {' '}
          <Link to={next}>Open the record</Link>
        </>
      )}
    </p>
  ) : null;

  // A purchase contract opens as the contract screen in review mode; the other kinds (a sales contract
  // included) keep this page with their confirm form below the values read
  if (draft.kind === 'purchase_contract') {
    return (
      <ContractReview
        key={JSON.stringify(draft.fields)}
        draft={draft}
        fieldLabels={fieldLabels}
        options={options}
        errors={errors}
        busy={busy}
        onFileAttached={fileAttached}
        notice={recordNotice}
        fieldRules={fieldRules}
        below={readingTools}
        teach={teachMe}
      />
    );
  }

  return (
    <>
      <p className="breadcrumb">
        <Bot aria-hidden="true" size={14} /> Laimon
      </p>
      <h1>Check what Laimon read</h1>
      <p className="muted">
        {kindLabel} · from <strong>{draft.filename}</strong>. Nothing is saved until you confirm.
      </p>
      {!open && (
        <p className="notice">
          This draft was already {draft.status}.
          {search.get('confirmed') && next && next.startsWith('/') && !next.startsWith('//') && (
            <>
              {' '}
              <Link to={next}>Open the record</Link>
            </>
          )}
        </p>
      )}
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
        onAttached={fileAttached}
      />
      {readingTools}
      <InvoiceMoneyCard kind={draft.kind} fields={draft.fields} />
      <Form method="post" className="panel-form draft" key={JSON.stringify(draft.fields)}>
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
                    {field?.edited
                      ? 'edited by you'
                      : field?.value == null
                        ? 'not found'
                        : `${level} confidence (${Math.round((field?.confidence ?? 0) * 100)}%)`}
                  </span>
                  {field?.evidence && <span className="draft__evidence">“{field.evidence}”</span>}
                  {fieldRules[name] && (
                    <span className="draft__rule">Rule: {fieldRules[name].instruction}</span>
                  )}
                </p>
              </div>
            );
          })}
          {documentKind && (
            <ConfirmDocumentFields
              kind={documentKind}
              fields={draft.fields}
              links={links}
              options={options}
              errors={errors}
              hasFile={draft.hasFile}
            />
          )}
          <div className="form-actions">
            {(isCompany || documentKind) && (
              <button
                type="submit"
                name="intent"
                value="confirm"
                className="button button--primary"
                disabled={!isCompany && !draft.hasFile}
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
