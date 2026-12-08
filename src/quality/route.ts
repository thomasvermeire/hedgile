import { redirect, type ActionFunctionArgs } from 'react-router';
import type { Delivery, Lot } from '../deliveries/deliveries';
import { api } from '../web/api';
import type { Analysis, Certificate, InspectionLot } from './analysis';
import type { QualityStage } from './stages';

export async function inspectionLotsLoader() {
  const [{ inspectionLots }, { deliveries }, { lots }] = await Promise.all([
    api.get<{ inspectionLots: InspectionLot[] }>('/inspection-lots'),
    api.get<{ deliveries: Delivery[] }>('/deliveries'),
    api.get<{ lots: Lot[] }>('/lots'),
  ]);
  return { inspectionLots, deliveries, lots };
}

export async function analysesLoader() {
  const [{ analyses }, { lots }, { inspectionLots }, stages] = await Promise.all([
    api.get<{ analyses: Analysis[] }>('/analyses'),
    api.get<{ lots: Lot[] }>('/lots'),
    api.get<{ inspectionLots: InspectionLot[] }>('/inspection-lots'),
    api.get<{ stages: QualityStage[] }>('/quality-stages'),
  ]);
  return {
    analyses,
    lots,
    inspectionLots,
    stages: stages.stages.filter((s) => s.status === 'active'),
  };
}

export async function certificatesLoader() {
  const [{ certificates }, { lots }, { inspectionLots }, { analyses }] = await Promise.all([
    api.get<{ certificates: Certificate[] }>('/certificates'),
    api.get<{ lots: Lot[] }>('/lots'),
    api.get<{ inspectionLots: InspectionLot[] }>('/inspection-lots'),
    api.get<{ analyses: Analysis[] }>('/analyses'),
  ]);
  return { certificates, lots, inspectionLots, analyses };
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export async function inspectionLotsAction({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const result = await api.post('/inspection-lots', {
    deliveryId: text(form, 'deliveryId'),
    lotId: text(form, 'lotId'),
    inspector: text(form, 'inspector'),
    inspectionDate: text(form, 'inspectionDate'),
    postingDate: text(form, 'postingDate'),
  });
  if (!result.ok) return { errors: result.errors };
  return redirect('/process/quality/inspection-lots');
}

export async function analysesAction({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const elements: { element: string; percentage: string; basis: string }[] = [];
  for (let n = 0; n < 10; n++) {
    const element = text(form, `element.${n}.element`);
    const percentage = text(form, `element.${n}.percentage`);
    if (element || percentage) {
      elements.push({ element, percentage, basis: text(form, `element.${n}.basis`) });
    }
  }
  const result = await api.post('/analyses', {
    lotId: text(form, 'lotId'),
    stageId: text(form, 'stageId'),
    inspectionLotId: text(form, 'inspectionLotId'),
    analysisDate: text(form, 'analysisDate'),
    postingDate: text(form, 'postingDate'),
    elements,
  });
  if (!result.ok) return { errors: result.errors };
  return redirect('/process/quality/analysis');
}

export async function certificatesAction({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const result = await api.post('/certificates', {
    inspectionLotId: text(form, 'inspectionLotId'),
    lotId: text(form, 'lotId'),
    analysisId: text(form, 'analysisId'),
    kind: text(form, 'kind'),
    issuer: text(form, 'issuer'),
    issuedDate: text(form, 'issuedDate'),
    postingDate: text(form, 'postingDate'),
  });
  if (!result.ok) return { errors: result.errors };
  return redirect('/process/quality/certificates-of-analysis');
}
