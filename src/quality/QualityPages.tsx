import { Form, useNavigation, useSearchParams } from 'react-router';
import type { Delivery, Lot } from '../deliveries/deliveries';
import { Heading, Select, SubmitButton, useErrors, useTestMode } from '../deliveries/ProcessPages';
import { isBackdated, today } from '../posting/dates';
import { Field } from '../ui/Field';
import { PostingDateField } from '../ui/PostingDateField';
import { PostingDates } from '../ui/PostingDates';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { rowClassName } from '../ui/rows';
import {
  certificateKindLabels,
  certificateKinds,
  type Analysis,
  type Certificate,
  type InspectionLot,
} from './analysis';
import type { QualityStage } from './stages';

const lotOptions = (lots: Lot[]) => lots.map((l) => ({ value: l.id, label: l.number }));
const inspectionOptions = (items: InspectionLot[]) =>
  items.map((i) => ({ value: i.id, label: `${i.number} · ${i.deliveryNumber}` }));

export function InspectionLotsPage({
  inspectionLots,
  deliveries,
  lots,
}: {
  inspectionLots: InspectionLot[];
  deliveries: Delivery[];
  lots: Lot[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  return (
    <>
      <Heading direction="quality" title="Inspection lots" />
      <table className="process-table">
        <thead>
          <tr>
            <th>Inspection lot</th>
            <th>Delivery</th>
            <th>Lot</th>
            <th>Inspector</th>
            <th>Date</th>
            <th>Dates</th>
          </tr>
        </thead>
        <tbody>
          {inspectionLots.map((i) => (
            <tr
              key={i.id}
              className={rowClassName({ backtrading: isBackdated(i.postingDate, i.systemDate) })}
            >
              <td>{i.number}</td>
              <td>{i.deliveryNumber}</td>
              <td>{i.lotNumber ?? 'Whole delivery'}</td>
              <td>{i.inspector}</td>
              <td>{i.inspectionDate}</td>
              <td>
                <PostingDates systemDate={i.systemDate} postingDate={i.postingDate} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Form method="post" className="panel-form">
        <h2>New inspection lot</h2>
        <Select
          label="Delivery"
          name="deliveryId"
          error={errors.deliveryId}
          options={deliveries.map((d) => ({ value: d.id, label: d.number }))}
        />
        <Select
          label="Lot (empty: whole delivery)"
          name="lotId"
          error={errors.lotId}
          options={lotOptions(lots)}
        />
        <Field label="Inspector" name="inspector" error={errors.inspector} required />
        <Field
          label="Inspection date"
          name="inspectionDate"
          type="date"
          defaultValue={today()}
          error={errors.inspectionDate}
          required
        />
        <PostingDateField testMode={testMode} error={errors.postingDate} />
        <SubmitButton label="Save inspection lot" />
      </Form>
    </>
  );
}

export function AnalysesPage({
  analyses,
  lots,
  inspectionLots,
  stages,
}: {
  analyses: Analysis[];
  lots: Lot[];
  inspectionLots: InspectionLot[];
  stages: QualityStage[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  return (
    <>
      <Heading direction="quality" title="Analysis" />
      <table className="process-table">
        <thead>
          <tr>
            <th>Lot</th>
            <th>Stage</th>
            <th>Date</th>
            <th>Elements</th>
            <th>Dates</th>
          </tr>
        </thead>
        <tbody>
          {analyses.map((a) => (
            <tr
              key={a.id}
              className={rowClassName({ backtrading: isBackdated(a.postingDate, a.systemDate) })}
            >
              <td>{a.lotNumber}</td>
              <td>
                {a.stageCode} · {a.stageName}
              </td>
              <td>{a.analysisDate}</td>
              <td>
                {a.elements.map((e) => (
                  <span key={e.element}>
                    {e.element}{' '}
                    <ProvenanceValue
                      objectType="analysis"
                      objectId={a.id}
                      field={`pct:${e.element}`}
                    >
                      {e.percentage}% {e.basis}
                    </ProvenanceValue>{' '}
                  </span>
                ))}
              </td>
              <td>
                <PostingDates systemDate={a.systemDate} postingDate={a.postingDate} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Form method="post" className="panel-form">
        <h2>New analysis</h2>
        <Select label="Lot" name="lotId" error={errors.lotId} options={lotOptions(lots)} />
        <Select
          label="Quality stage"
          name="stageId"
          error={errors.stageId}
          options={stages.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))}
        />
        <Select
          label="Inspection lot"
          name="inspectionLotId"
          error={errors.inspectionLotId}
          options={inspectionOptions(inspectionLots)}
        />
        <Field
          label="Analysis date"
          name="analysisDate"
          type="date"
          defaultValue={today()}
          error={errors.analysisDate}
          required
        />
        <PostingDateField testMode={testMode} error={errors.postingDate} />
        <h3>Elements</h3>
        {[0, 1, 2, 3].map((n) => (
          <div className="form-row" key={n}>
            <Field label="Element" name={`element.${n}.element`} placeholder="Ni" />
            <Field label="%" name={`element.${n}.percentage`} />
            <Field label="Basis" name={`element.${n}.basis`} placeholder="NDW or NWW" />
          </div>
        ))}
        {errors.elements && <p className="field__error">{errors.elements}</p>}
        <SubmitButton label="Save analysis" />
      </Form>
    </>
  );
}

export function CertificatesPage({
  certificates,
  lots,
  inspectionLots,
  analyses,
}: {
  certificates: Certificate[];
  lots: Lot[];
  inspectionLots: InspectionLot[];
  analyses: Analysis[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  const loading = useNavigation().state === 'loading';
  const [params, setParams] = useSearchParams();
  const showForm = params.has('new');
  return (
    <>
      <Heading direction="quality" title="Certificates of Analysis" />
      {!showForm && (
        <p>
          <button
            type="button"
            className="button button--primary"
            onClick={() => setParams({ new: '' })}
          >
            + New certificate
          </button>
        </p>
      )}
      {loading ? (
        <p className="muted" role="status">
          Loading certificates…
        </p>
      ) : certificates.length === 0 ? (
        <div className="empty-state">
          <p>No certificates yet</p>
          <p className="muted">Add the first one with the “+ New certificate” button.</p>
        </div>
      ) : (
        <table className="process-table">
          <thead>
            <tr>
              <th>Certificate</th>
              <th>Kind</th>
              <th>Inspection lot</th>
              <th>Lot</th>
              <th>Issuer</th>
              <th>Issued</th>
            </tr>
          </thead>
          <tbody>
            {certificates.map((c) => (
              <tr
                key={c.id}
                className={rowClassName({ backtrading: isBackdated(c.postingDate, c.systemDate) })}
              >
                <td>{c.number}</td>
                <td>{certificateKindLabels[c.kind]}</td>
                <td>{c.inspectionLotNumber}</td>
                <td>{c.lotNumber}</td>
                <td>{c.issuer}</td>
                <td>{c.issuedDate}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {showForm && (
        <Form method="post" className="panel-form">
          <h2>New certificate</h2>
          <Select
            label="Kind"
            name="kind"
            error={errors.kind}
            options={certificateKinds.map((k) => ({ value: k, label: certificateKindLabels[k] }))}
          />
          <Field label="Issuer" name="issuer" error={errors.issuer} required />
          <Select
            label="Inspection lot"
            name="inspectionLotId"
            error={errors.inspectionLotId}
            options={inspectionOptions(inspectionLots)}
          />
          <Select label="Lot" name="lotId" error={errors.lotId} options={lotOptions(lots)} />
          <Select
            label="Analysis"
            name="analysisId"
            error={errors.analysisId}
            options={analyses.map((a) => ({
              value: a.id,
              label: `${a.lotNumber} · ${a.stageCode}`,
            }))}
          />
          <Field
            label="Issued"
            name="issuedDate"
            type="date"
            defaultValue={today()}
            error={errors.issuedDate}
            required
          />
          <PostingDateField testMode={testMode} error={errors.postingDate} />
          <div className="form-actions">
            <SubmitButton label="Save certificate" />
            <button type="button" className="button" onClick={() => setParams({})}>
              Cancel
            </button>
          </div>
        </Form>
      )}
    </>
  );
}
