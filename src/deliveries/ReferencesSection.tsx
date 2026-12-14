import { Field } from '../ui/Field';
import { FormSection } from '../ui/FormTemplate';
import {
  NO_SHIPMENT_REFERENCES,
  SHIPMENT_REFERENCE_LABELS,
  type ShipmentReferences,
} from './references';

type Errors = Partial<Record<string, string>>;

/**
 * The shipment references of a delivery inside its form (new delivery and the delivery page): B/L number
 * and date, vessel or conveyance, shipment number, place of loading. All optional; an empty field is sent
 * as unknown (null). They are what an invoice is matched to the delivery by.
 */
export function ShipmentReferencesFields({
  references,
  errors,
}: {
  references: ShipmentReferences | null;
  errors: Errors;
}) {
  const r = references ?? NO_SHIPMENT_REFERENCES;
  return (
    <FormSection
      title="Shipment references"
      subtitle="What the shipment is known by on its documents. An invoice that prints the B/L number, the vessel or the shipment number is matched to this delivery. Leave unknown references empty."
      columns={3}
    >
      <Field
        label={SHIPMENT_REFERENCE_LABELS.blNumber}
        name="blNumber"
        defaultValue={r.blNumber}
        error={errors.blNumber}
      />
      <Field
        label={SHIPMENT_REFERENCE_LABELS.blDate}
        name="blDate"
        type="date"
        defaultValue={r.blDate}
        error={errors.blDate}
      />
      <Field
        label={SHIPMENT_REFERENCE_LABELS.vessel}
        name="vessel"
        defaultValue={r.vessel}
        error={errors.vessel}
      />
      <Field
        label={SHIPMENT_REFERENCE_LABELS.shipmentNumber}
        name="shipmentNumber"
        defaultValue={r.shipmentNumber}
        error={errors.shipmentNumber}
      />
      <Field
        label={SHIPMENT_REFERENCE_LABELS.placeOfLoading}
        name="placeOfLoading"
        defaultValue={r.placeOfLoading}
        error={errors.placeOfLoading}
      />
    </FormSection>
  );
}
