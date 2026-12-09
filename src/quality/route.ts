import { redirect, type ActionFunctionArgs } from 'react-router';
import type { Delivery, Lot } from '../deliveries/deliveries';
import { api } from '../web/api';
import { listUrlOf } from '../deliveries/route';
import type { Analysis, Certificate, InspectionLot } from './analysis';
import type { QualityStage } from './stages';

export async function inspectionLotsLoader() {
  const { inspectionLots } = await api.get<{ inspectionLots: InspectionLot[] }>('/inspection-lots');
  return { inspectionLots };
}

export async function analysesListLoader() {
  const { analyses } = await api.get<{ analyses: Analysis[] }>('/analyses');
  return { analyses };
}

export async function certificatesListLoader() {
  const { certificates } = await api.get<{ certificates: Certificate[] }>('/certificates');
  return { certificates };
}

/** The new inspection lot page: the deliveries and lots to choose from. */
export async function inspectionLotFormLoader() {
  const [{ inspectionLots }, { deliveries }, { lots }] = await Promise.all([
    api.get<{ inspectionLots: InspectionLot[] }>('/inspection-lots'),
    api.get<{ deliveries: Delivery[] }>('/deliveries'),
    api.get<{ lots: Lot[] }>('/lots'),
  ]);
  return { inspectionLots, deliveries, lots };
}

/** The new analysis page: lots, inspection lots and the active quality stages. */
export async function analysisFormLoader() {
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

/** The new certificate page: lots, inspection lots and analyses. */
export async function certificateFormLoader() {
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
  return redirect(listUrlOf(request));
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
  return redirect(listUrlOf(request));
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
  return redirect(listUrlOf(request));
}
