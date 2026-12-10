import type { ReactNode } from 'react';
import { Link } from 'react-router';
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
  paymentText,
  periodText,
  provisionalText,
  shipmentText,
} from './review-lines';
import { ReviewCard, ReviewLine, type ReviewEnv, type Values } from './ReviewLine';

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
  pills: { parties: ReactNode; dates: ReactNode; terms: ReactNode };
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
  const posting: Values = { postingDate: start('postingDate') || today() };

  return (
    <>
      {notices}
      <ReviewCard
        title="Parties and references"
        subtitle="Who the contract is with and the numbers it carries."
        pill={pills.parties}
      >
        <ReviewLine
          label="Vendor"
          names={same('partnerId')}
          initial={partnerId}
          openAtStart={allEmpty(partnerId) || flagged(['partnerId'])}
          errorKeys={['partnerId']}
          display={(v) => vendorLabel(v.partnerId ?? '')}
          edit={(v) => (
            <>
              <Select
                label="Vendor"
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
      </ReviewCard>

      <ReviewCard
        title="Dates"
        subtitle="When the contract runs and when the goods are expected."
        pill={pills.dates}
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
      </ReviewCard>

      <ReviewCard
        title="Commercial terms"
        subtitle="Settlement currency, provisional invoicing and payment."
        pill={pills.terms}
      >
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
      </ReviewCard>
    </>
  );
}
