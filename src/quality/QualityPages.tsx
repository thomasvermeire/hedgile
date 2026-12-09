import type { Delivery, Lot } from '../deliveries/deliveries';
import { Select, useErrors, useTestMode } from '../deliveries/ProcessPages';
import { isBackdated, today } from '../posting/dates';
import type { Column } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { formatDate } from '../ui/format';
import { FormPage } from '../ui/FormPage';
import { FormSection } from '../ui/FormTemplate';
import { ListPage } from '../ui/ListPage';
import { PostingDateField } from '../ui/PostingDateField';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { rowClassName } from '../ui/rows';
import {
  certificateKindLabels,
  certificateKinds,
  type Analysis,
  type Certificate,
  type InspectionLot,
} from './analysis';
import { analysisRules, certificateRules, inspectionLotRules } from './list-view';
import type { QualityStage } from './stages';

export const INSPECTION_LOTS_URL = '/process/quality/inspection-lots';
export const ANALYSIS_URL = '/process/quality/analysis';
export const CERTIFICATES_URL = '/process/quality/certificates-of-analysis';

const QUALITY = { label: 'Process' };
const SIDE = { label: 'Quality' };

const lotOptions = (lots: Lot[]) => lots.map((l) => ({ value: l.id, label: l.number }));
const inspectionOptions = (items: InspectionLot[]) =>
  items.map((i) => ({ value: i.id, label: `${i.number} · ${i.deliveryNumber}` }));

const posted = (r: { postingDate: string; systemDate: string }) =>
  isBackdated(r.postingDate, r.systemDate) ? 'Backdated' : 'On date';
const backdatedRow = (r: { postingDate: string; systemDate: string }) =>
  rowClassName({ backtrading: isBackdated(r.postingDate, r.systemDate) });
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---- Inspection lots ----------------------------------------------------------------------------

export function InspectionLotsList({ inspectionLots }: { inspectionLots: InspectionLot[] }) {
  const columns: Column<InspectionLot>[] = [
    { key: 'number', header: 'Inspection lot', primary: true, render: (i) => i.number },
    { key: 'delivery', header: 'Delivery', render: (i) => i.deliveryNumber },
    { key: 'lot', header: 'Lot', render: (i) => i.lotNumber ?? 'Whole delivery' },
    { key: 'inspector', header: 'Inspector', render: (i) => i.inspector },
    {
      key: 'date',
      header: 'Inspected ↓',
      render: (i) => <span className="nowrap">{formatDate(i.inspectionDate)}</span>,
    },
    { key: 'posted', header: 'Posted', render: posted },
  ];
  return (
    <ListPage
      list="inspection-lots"
      breadcrumb={[QUALITY, SIDE, { label: 'Inspection lots' }]}
      title="Inspection lots"
      noun={{ singular: 'inspection lot', plural: 'inspection lots' }}
      summary={(rows) => count(rows.length, 'inspection lot', 'inspection lots')}
      newTo={`${INSPECTION_LOTS_URL}/new`}
      newLabel="New inspection lot"
      rows={inspectionLots}
      rules={inspectionLotRules}
      selects={[
        {
          key: 'delivery',
          label: 'Delivery',
          allLabel: 'All deliveries',
          pick: (i) => ({ value: i.deliveryId, label: i.deliveryNumber }),
        },
        {
          key: 'inspector',
          label: 'Inspector',
          allLabel: 'All inspectors',
          pick: (i) => ({ value: i.inspector, label: i.inspector }),
        },
      ]}
      search={{
        label: 'Search inspection lots',
        placeholder: 'Inspection lot, delivery, lot or inspector',
      }}
      dateLabel="Inspected"
      caption="Inspection lots"
      columns={columns}
      rowKey={(i) => i.id}
      rowClassName={backdatedRow}
      emptyHint="An inspection lot orders the analysis of a delivery or one of its lots."
    />
  );
}

export function InspectionLotForm({ deliveries, lots }: { deliveries: Delivery[]; lots: Lot[] }) {
  const errors = useErrors();
  const testMode = useTestMode();
  return (
    <FormPage
      breadcrumb={[
        QUALITY,
        SIDE,
        { label: 'Inspection lots', to: INSPECTION_LOTS_URL },
        { label: 'New inspection lot' },
      ]}
      title="New inspection lot"
      listUrl={INSPECTION_LOTS_URL}
      formId="inspection-lot-form"
      saveLabel="Save inspection lot"
      sectionTitle="Inspection lot"
      hasErrors={Object.keys(errors).length > 0}
    >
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
    </FormPage>
  );
}

// ---- Analysis -----------------------------------------------------------------------------------

export function AnalysesList({ analyses }: { analyses: Analysis[] }) {
  const columns: Column<Analysis>[] = [
    { key: 'lot', header: 'Lot', primary: true, render: (a) => a.lotNumber },
    { key: 'stage', header: 'Stage', render: (a) => `${a.stageCode} · ${a.stageName}` },
    {
      key: 'date',
      header: 'Analysed ↓',
      render: (a) => <span className="nowrap">{formatDate(a.analysisDate)}</span>,
    },
    {
      key: 'elements',
      header: 'Elements',
      render: (a) =>
        a.elements.map((e) => (
          <span key={e.element}>
            {e.element}{' '}
            <ProvenanceValue objectType="analysis" objectId={a.id} field={`pct:${e.element}`}>
              {e.percentage}% {e.basis}
            </ProvenanceValue>{' '}
          </span>
        )),
    },
    { key: 'posted', header: 'Posted', render: posted },
  ];
  return (
    <ListPage
      list="analyses"
      breadcrumb={[QUALITY, SIDE, { label: 'Analysis' }]}
      title="Analysis"
      noun={{ singular: 'analysis', plural: 'analyses' }}
      summary={(rows) => count(rows.length, 'analysis', 'analyses')}
      newTo={`${ANALYSIS_URL}/new`}
      newLabel="New analysis"
      rows={analyses}
      rules={analysisRules}
      selects={[
        {
          key: 'lot',
          label: 'Lot',
          allLabel: 'All lots',
          pick: (a) => ({ value: a.lotId, label: a.lotNumber }),
        },
        {
          key: 'stage',
          label: 'Stage',
          allLabel: 'All stages',
          pick: (a) => ({ value: a.stageId, label: `${a.stageCode} · ${a.stageName}` }),
        },
      ]}
      search={{ label: 'Search analyses', placeholder: 'Lot, stage or element' }}
      dateLabel="Analysed"
      caption="Analyses"
      columns={columns}
      rowKey={(a) => a.id}
      rowClassName={backdatedRow}
      emptyHint="An analysis holds the element percentages of a lot at a quality stage."
    />
  );
}

export function AnalysisForm({
  lots,
  inspectionLots,
  stages,
}: {
  lots: Lot[];
  inspectionLots: InspectionLot[];
  stages: QualityStage[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  return (
    <FormPage
      breadcrumb={[
        QUALITY,
        SIDE,
        { label: 'Analysis', to: ANALYSIS_URL },
        { label: 'New analysis' },
      ]}
      title="New analysis"
      listUrl={ANALYSIS_URL}
      formId="analysis-form"
      saveLabel="Save analysis"
      sectionTitle="Analysis"
      hasErrors={Object.keys(errors).length > 0}
      after={
        <FormSection
          title="Elements"
          columns={3}
          note={
            errors.elements ? <span className="field__error">{errors.elements}</span> : undefined
          }
        >
          {[0, 1, 2, 3].map((n) => (
            <ElementRow key={n} n={n} />
          ))}
        </FormSection>
      }
    >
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
    </FormPage>
  );
}

function ElementRow({ n }: { n: number }) {
  return (
    <>
      <Field label="Element" name={`element.${n}.element`} placeholder="Ni" />
      <Field label="%" name={`element.${n}.percentage`} />
      <Field label="Basis" name={`element.${n}.basis`} placeholder="NDW or NWW" />
    </>
  );
}

// ---- Certificates -------------------------------------------------------------------------------

export function CertificatesList({ certificates }: { certificates: Certificate[] }) {
  const columns: Column<Certificate>[] = [
    { key: 'number', header: 'Certificate', primary: true, render: (c) => c.number },
    { key: 'kind', header: 'Kind', render: (c) => certificateKindLabels[c.kind] },
    { key: 'inspectionLot', header: 'Inspection lot', render: (c) => c.inspectionLotNumber },
    { key: 'lot', header: 'Lot', render: (c) => c.lotNumber },
    { key: 'issuer', header: 'Issuer', render: (c) => c.issuer },
    {
      key: 'issued',
      header: 'Issued ↓',
      render: (c) => <span className="nowrap">{formatDate(c.issuedDate)}</span>,
    },
    { key: 'posted', header: 'Posted', render: posted },
  ];
  return (
    <ListPage
      list="certificates"
      breadcrumb={[QUALITY, SIDE, { label: 'Certificates of Analysis' }]}
      title="Certificates of Analysis"
      noun={{ singular: 'certificate', plural: 'certificates' }}
      summary={(rows) => count(rows.length, 'certificate', 'certificates')}
      newTo={`${CERTIFICATES_URL}/new`}
      newLabel="New certificate"
      rows={certificates}
      rules={certificateRules}
      selects={[
        {
          key: 'kind',
          label: 'Kind',
          allLabel: 'All kinds',
          pick: (c) => ({ value: c.kind, label: certificateKindLabels[c.kind] }),
        },
        {
          key: 'inspectionLot',
          label: 'Inspection lot',
          allLabel: 'All inspection lots',
          pick: (c) => ({ value: c.inspectionLotId, label: c.inspectionLotNumber }),
        },
      ]}
      search={{
        label: 'Search certificates',
        placeholder: 'Certificate, inspection lot, lot or issuer',
      }}
      dateLabel="Issued"
      caption="Certificates of analysis"
      columns={columns}
      rowKey={(c) => c.id}
      rowClassName={backdatedRow}
      emptyHint="A certificate is issued for an inspection lot."
    />
  );
}

export function CertificateForm({
  lots,
  inspectionLots,
  analyses,
}: {
  lots: Lot[];
  inspectionLots: InspectionLot[];
  analyses: Analysis[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  return (
    <FormPage
      breadcrumb={[
        QUALITY,
        SIDE,
        { label: 'Certificates of Analysis', to: CERTIFICATES_URL },
        { label: 'New certificate' },
      ]}
      title="New certificate"
      listUrl={CERTIFICATES_URL}
      formId="certificate-form"
      saveLabel="Save certificate"
      sectionTitle="Certificate"
      hasErrors={Object.keys(errors).length > 0}
    >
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
    </FormPage>
  );
}
