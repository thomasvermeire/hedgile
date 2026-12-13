import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { DEFAULT_INCOTERM_VERSION, incotermRules, incotermVersions } from '../contracts/incoterms';
import { currencyOptions } from '../currencies/currencies';
import { Select } from '../deliveries/ProcessPages';
import { Field } from '../ui/Field';
import { formatDate } from '../ui/format';
import { today } from '../posting/dates';
import { PostingDateField } from '../ui/PostingDateField';
import type { ConfirmOptions } from './ConfirmDocumentFields';
import {
  allEmpty,
  deliveryText,
  incotermLineText,
  paymentText,
  periodText,
  provisionalText,
  shipmentText,
} from './review-lines';
import { ReviewCard, ReviewLine, StaticLine, type ReviewEnv, type Values } from './ReviewLine';

const same = (...names: string[]) => Object.fromEntries(names.map((n) => [n, n]));

/**
 * The Header tab of a contract draft in review mode: three cards of read-only lines with a pencil.
 * A line that combines values (the period, the delivery, the payment days) edits them together in one
 * row. Every input keeps the name the confirm form always had.
 */
export function HeaderTab({
  env,
  options,
  starts,
  flagged,
  vendorName,
  testMode,
  notices,
  pills,
  role = 'Vendor',
  saved = false,
  isNew = false,
}: {
  env: ReviewEnv;
  options: ConfirmOptions;
  /** What each form field starts with (from the draft). */
  starts: Record<string, string>;
  /** Is any of these form fields to check? */
  flagged: (names: readonly string[]) => boolean;
  /** The vendor as the document prints it. */
  vendorName: string;
  testMode: boolean;
  /** Lines of the draft that could not be read. */
  notices: ReactNode;
  pills?: { parties?: ReactNode; dates?: ReactNode; terms?: ReactNode };
  /** Vendor on a purchase, Customer on a sale. */
  role?: 'Vendor' | 'Customer';
  /**
   * The contract is saved: the posting date is fixed (shown, not edited) and the two terms the draft
   * does not carry (holding title date, spot exchange rate) get their lines.
   */
  saved?: boolean;
  /**
   * With `saved`: the contract form of a contract that is not created yet. The posting date is typed
   * (it is fixed only once saved) and their document reference, which the contract form does not post,
   * has no line.
   */
  isNew?: boolean;
}) {
  const start = (name: string) => starts[name] ?? '';
  const values = (...names: string[]): Values =>
    Object.fromEntries(names.map((n) => [n, start(n)]));
  const match = options.vendorMatch;
  const vendorLabel = (id: string) => {
    const vendor = options.vendors.find((v) => v.id === id);
    return vendor ? `${vendor.name} · ${vendor.number}` : '';
  };
  const partnerId = values('partnerId');
  const period = values('startDate', 'endDate');
  const delivery = values('deliveryDate', 'expectedDeliveryMonth');
  const shipment = values('expectedShipmentMonth');
  const currency: Values = { currency: start('currency') || 'USD' };
  const provisional = values('provisionalPct');
  const payment = values('paymentDaysProvisional', 'paymentDaysFinal');
  const terms = values('incoterm', 'incotermPlace', 'incotermVersion');
  const posting: Values = { postingDate: start('postingDate') || today() };
  const holding = values('holdingTitleDate');
  const type = values('contractType');
  const spot = values('spotExchangeRate');

  return (
    <>
      {notices}
      <ReviewCard
        title="Parties and references"
        subtitle="Who the contract is with and the numbers it carries."
        pill={pills?.parties}
      >
        <ReviewLine
          label={role}
          names={same('partnerId')}
          initial={partnerId}
          openAtStart={allEmpty(partnerId) || flagged(['partnerId'])}
          errorKeys={['partnerId']}
          display={(v) => vendorLabel(v.partnerId ?? '')}
          edit={(v) => (
            <>
              <Select
                label={role}
                name="partnerId"
                defaultValue={v.partnerId ?? ''}
                error={env.error('partnerId')}
                options={options.vendors.map((p) => ({
                  value: p.id,
                  label: `${p.number} · ${p.name}`,
                }))}
              />
              {match?.status === 'matched' && (
                <p className="draft__meta">
                  {match.partner.name} is the vendor Laimon linked to “{vendorName}”.
                </p>
              )}
              {match?.status === 'ambiguous' && (
                <p className="draft__meta">
                  “{vendorName}” fits several vendors (
                  {match.candidates.map((p) => p.name).join(', ')}). Choose one.
                </p>
              )}
              {match?.status === 'proposed' && (
                <p className="draft__meta">
                  “{vendorName}” is not a vendor yet. Add it under{' '}
                  <Link to="/master-data/vendors">Vendors</Link> and reload this page, or choose
                  another.
                </p>
              )}
            </>
          )}
        />
        <ReviewLine
          label="Our contract number"
          hint="YOUR REFERENCE NO"
          names={same('ourReference')}
          initial={values('ourReference')}
          openAtStart={flagged(['ourReference'])}
          errorKeys={['ourReference']}
          display={(v) => v.ourReference ?? ''}
          edit={(v) => (
            <Field
              label="Our contract number"
              name="ourReference"
              defaultValue={v.ourReference}
              error={env.error('ourReference')}
            />
          )}
        />
        <ReviewLine
          label="Their contract number"
          hint="SALES CONTRACT NO"
          names={same('externalNumber')}
          initial={values('externalNumber')}
          openAtStart={flagged(['externalNumber'])}
          errorKeys={['externalNumber']}
          display={(v) => v.externalNumber ?? ''}
          edit={(v) => (
            <Field
              label="Their contract number"
              name="externalNumber"
              defaultValue={v.externalNumber}
              error={env.error('externalNumber')}
            />
          )}
        />
        {saved && isNew ? null : saved ? (
          <StaticLine
            label="Their document reference"
            hint="only if their invoices carry another number"
          >
            {start('counterpartyReference')}
          </StaticLine>
        ) : (
          <ReviewLine
            label="Their document reference"
            hint="only if their invoices carry another number"
            names={same('counterpartyReference')}
            initial={values('counterpartyReference')}
            openAtStart={false}
            errorKeys={['counterpartyReference']}
            display={(v) => v.counterpartyReference ?? ''}
            edit={(v) => (
              <Field
                label="Their document reference"
                name="counterpartyReference"
                defaultValue={v.counterpartyReference}
                error={env.error('counterpartyReference')}
              />
            )}
          />
        )}
      </ReviewCard>

      <ReviewCard
        title="Dates"
        subtitle="When the contract runs and when the goods are expected."
        pill={pills?.dates}
      >
        <ReviewLine
          label="Period"
          names={same('startDate', 'endDate')}
          initial={period}
          openAtStart={
            (period.startDate ?? '').trim() === '' ||
            (period.endDate ?? '').trim() === '' ||
            flagged(['startDate', 'endDate'])
          }
          errorKeys={['startDate', 'endDate']}
          display={periodText}
          edit={(v) => (
            <>
              <Field
                label="Start date"
                name="startDate"
                type="date"
                defaultValue={v.startDate}
                error={env.error('startDate')}
              />
              <Field
                label="End date"
                name="endDate"
                type="date"
                defaultValue={v.endDate}
                error={env.error('endDate')}
              />
            </>
          )}
        />
        <ReviewLine
          label="Delivery"
          names={same('deliveryDate', 'expectedDeliveryMonth')}
          initial={delivery}
          openAtStart={flagged(['deliveryDate', 'expectedDeliveryMonth'])}
          errorKeys={['deliveryDate', 'expectedDeliveryMonth']}
          display={deliveryText}
          edit={(v) => (
            <>
              <Field
                label="Delivery date"
                name="deliveryDate"
                type="date"
                defaultValue={v.deliveryDate}
                error={env.error('deliveryDate')}
              />
              <Field
                label="Expected delivery month (YYYY-MM)"
                name="expectedDeliveryMonth"
                defaultValue={v.expectedDeliveryMonth}
                error={env.error('expectedDeliveryMonth')}
              />
            </>
          )}
        />
        <ReviewLine
          label="Shipment"
          names={same('expectedShipmentMonth')}
          initial={shipment}
          openAtStart={flagged(['expectedShipmentMonth'])}
          errorKeys={['expectedShipmentMonth']}
          display={shipmentText}
          edit={(v) => (
            <Field
              label="Expected shipment month (YYYY-MM)"
              name="expectedShipmentMonth"
              defaultValue={v.expectedShipmentMonth}
              error={env.error('expectedShipmentMonth')}
            />
          )}
        />
        {saved && (
          <ReviewLine
            label="Holding title date"
            hint="holding title certificate"
            names={same('holdingTitleDate')}
            initial={holding}
            openAtStart={false}
            errorKeys={['holdingTitleDate']}
            display={(v) => (v.holdingTitleDate ? formatDate(v.holdingTitleDate) : '')}
            edit={(v) => (
              <Field
                label="Holding title certificate date"
                name="holdingTitleDate"
                type="date"
                defaultValue={v.holdingTitleDate}
                error={env.error('holdingTitleDate')}
              />
            )}
          />
        )}
        {saved && !isNew ? (
          <StaticLine label="Posting date">
            {posting.postingDate ? formatDate(posting.postingDate) : ''}
          </StaticLine>
        ) : (
          <ReviewLine
            label="Posting date"
            names={same('postingDate')}
            initial={posting}
            openAtStart={false}
            errorKeys={['postingDate']}
            display={(v) => formatDate(v.postingDate)}
            edit={(v) => (
              <PostingDateField
                testMode={testMode}
                defaultValue={v.postingDate}
                error={env.error('postingDate')}
              />
            )}
          />
        )}
      </ReviewCard>

      <ReviewCard
        title="Commercial terms"
        subtitle="Settlement currency, provisional invoicing and payment."
        pill={pills?.terms}
      >
        <ReviewLine
          label="Contract type"
          hint="spot: one delivery, term: called off over time"
          names={same('contractType')}
          initial={type}
          openAtStart={flagged(['contractType'])}
          errorKeys={['contractType']}
          display={(v) =>
            v.contractType === 'spot' ? 'Spot' : v.contractType === 'term' ? 'Term' : ''
          }
          edit={(v) => (
            <Select
              label="Contract type"
              name="contractType"
              defaultValue={v.contractType ?? ''}
              error={env.error('contractType')}
              options={[
                { value: '', label: 'Not stated' },
                { value: 'spot', label: 'Spot' },
                { value: 'term', label: 'Term' },
              ]}
            />
          )}
        />
        <ReviewLine
          label="Currency"
          names={same('currency')}
          initial={currency}
          openAtStart={allEmpty(currency) || flagged(['currency'])}
          errorKeys={['currency']}
          display={(v) => v.currency ?? ''}
          edit={(v) => (
            <Select
              label="Currency"
              name="currency"
              defaultValue={v.currency ?? ''}
              error={env.error('currency')}
              options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
            />
          )}
        />
        {saved && (
          <ReviewLine
            label="Spot exchange rate"
            names={same('spotExchangeRate')}
            initial={spot}
            openAtStart={false}
            errorKeys={['spotExchangeRate']}
            display={(v) => v.spotExchangeRate ?? ''}
            edit={(v) => (
              <Field
                label="Spot exchange rate"
                name="spotExchangeRate"
                defaultValue={v.spotExchangeRate}
                error={env.error('spotExchangeRate')}
              />
            )}
          />
        )}
        <ReviewLine
          label="Provisional invoice"
          names={same('provisionalPct')}
          initial={provisional}
          openAtStart={flagged(['provisionalPct'])}
          errorKeys={['provisionalPct']}
          display={provisionalText}
          edit={(v) => (
            <Field
              label="Provisional %"
              name="provisionalPct"
              defaultValue={v.provisionalPct}
              error={env.error('provisionalPct')}
            />
          )}
        />
        <ReviewLine
          label="Payment"
          names={same('paymentDaysProvisional', 'paymentDaysFinal')}
          initial={payment}
          openAtStart={flagged(['paymentDaysProvisional', 'paymentDaysFinal'])}
          errorKeys={['paymentDaysProvisional', 'paymentDaysFinal']}
          display={paymentText}
          edit={(v) => (
            <>
              <Field
                label="Payment days, provisional invoice"
                name="paymentDaysProvisional"
                defaultValue={v.paymentDaysProvisional}
                error={env.error('paymentDaysProvisional')}
              />
              <Field
                label="Payment days, final invoice"
                name="paymentDaysFinal"
                defaultValue={v.paymentDaysFinal}
                error={env.error('paymentDaysFinal')}
              />
            </>
          )}
        />
        <ReviewLine
          label="Delivery terms"
          hint="Incoterm"
          names={same('incoterm', 'incotermPlace', 'incotermVersion')}
          initial={terms}
          openAtStart={flagged(['incoterm', 'incotermPlace'])}
          errorKeys={['incoterm', 'incotermPlace', 'incotermVersion']}
          display={incotermLineText}
          edit={(v) => (
            <>
              <Select
                label="Incoterms rule"
                name="incoterm"
                defaultValue={v.incoterm ?? ''}
                error={env.error('incoterm')}
                options={[
                  { value: '', label: 'Not set' },
                  ...incotermRules.map((r) => ({ value: r, label: r })),
                ]}
              />
              <Field
                label="Named place (as printed)"
                name="incotermPlace"
                defaultValue={v.incotermPlace}
                error={env.error('incotermPlace')}
              />
              <Select
                label="Incoterms version"
                name="incotermVersion"
                defaultValue={v.incotermVersion || DEFAULT_INCOTERM_VERSION}
                error={env.error('incotermVersion')}
                options={incotermVersions.map((x) => ({ value: x, label: x }))}
              />
            </>
          )}
        />
      </ReviewCard>
    </>
  );
}
