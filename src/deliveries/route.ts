import { data, redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import type { ContractItem, ContractSummary, Direction } from '../contracts/contracts';
import type { LotPenalty as LotPenaltyView } from '../contracts/rejection';
import type { StorageLocationOption } from '../master-data/plants';
import { api } from '../web/api';
import type { CallOff, Delivery, Lot, Totals } from './deliveries';
import type { OutturnRow } from './declared';
import { declaredBody } from './DeclaredSection';
import { referencesBody } from './references';
import type { QualityStage } from '../quality/stages';
import type { ActiveQuality } from '../quality/analysis';
import { deliveryRows } from './list-view';
import { lotsUrl, sideSlug } from './urls';

/** `purchasing` and `sales` in the address are the two sides of the process. */
export function sideOf(params: { side?: string | undefined }): Direction {
  // The Inbound Delivery menu entry has no side in its address: it is purchasing.
  if (params.side === 'purchasing' || params.side === undefined) return 'purchase';
  if (params.side === 'sales') return 'sales';
  throw data('Not found', { status: 404 });
}

export { sideSlug };

export interface ContractWithItems extends ContractSummary {
  items: ContractItem[];
}

export async function callOffsLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const { callOffs } = await api.get<{ callOffs: CallOff[] }>(`/call-offs?direction=${direction}`);
  return { direction, callOffs };
}

/** The new call-off page: the contracts with their items to choose from. */
export async function callOffFormLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const { contracts } = await api.get<{ contracts: ContractSummary[] }>(
    `/contracts?direction=${direction}`
  );
  const contractsWithItems = await Promise.all(
    contracts.map(async (c) => ({
      ...c,
      items: (await api.get<{ items: ContractItem[] }>(`/contracts/${c.id}/items`)).items,
    }))
  );
  return { direction, contracts: contractsWithItems };
}

/** The deliveries list: each delivery with its vendor, NWW and lots, worked out from the lots. */
export async function deliveriesLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const [{ deliveries }, { lots }, { contracts }] = await Promise.all([
    api.get<{ deliveries: Delivery[] }>(`/deliveries?direction=${direction}`),
    api.get<{ lots: Lot[] }>(`/lots?direction=${direction}`),
    api.get<{ contracts: ContractSummary[] }>(`/contracts?direction=${direction}`),
  ]);
  return { direction, deliveries: deliveryRows(deliveries, lots, contracts) };
}

/** The new delivery page: the call-offs to deliver against and the stages of the declared assays. */
export async function deliveryFormLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const [{ callOffs }, { stages }] = await Promise.all([
    api.get<{ callOffs: CallOff[] }>(`/call-offs?direction=${direction}`),
    api.get<{ stages: QualityStage[] }>('/quality-stages'),
  ]);
  return { direction, callOffs, stages };
}

/** One delivery: its declared figures, what its lots add up to and the outturn. */
export async function deliveryRecordLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const [delivery, { stages }] = await Promise.all([
    api.get<Delivery & { totals: Totals; outturn: OutturnRow[] | null }>(
      `/deliveries/${encodeURIComponent(params.deliveryId ?? '')}`
    ),
    api.get<{ stages: QualityStage[] }>('/quality-stages'),
  ]);
  if (delivery.direction !== direction) throw data('Not found', { status: 404 });
  const { totals, outturn, ...rest } = delivery;
  return { direction, delivery: rest, totals, outturn, stages };
}

/**
 * Saves the shipment references and the declared figures of one delivery and stays on its page. The
 * references go first (they change nothing else); a refused reference stops before the declared figures.
 */
export async function deliveryRecordAction({ request, params }: ActionFunctionArgs) {
  sideOf(params);
  const form = await request.formData();
  const deliveryPath = `/deliveries/${encodeURIComponent(params.deliveryId ?? '')}`;
  const references = await api.put(`${deliveryPath}/references`, referencesBody(form));
  if (!references.ok) return { errors: references.errors };
  const result = await api.put(`${deliveryPath}/declared`, {
    ...declaredBody(form),
    postingDate: text(form, 'postingDate'),
  });
  if (!result.ok) return { errors: result.errors };
  return redirect(new URL(request.url).pathname);
}

export async function lotsLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const [{ lots }, { deliveries }, locations] = await Promise.all([
    api.get<{ lots: Lot[] }>(`/lots?direction=${direction}`),
    api.get<{ deliveries: Delivery[] }>(`/deliveries?direction=${direction}`),
    api.get<{ options: StorageLocationOption[] }>('/plants/storage-location-options'),
  ]);
  return { direction, lots, deliveries, locations: locations.options };
}

/** The form of a new lot (`lots/new`) or of an existing one (`lots/:lotId`), with its parent delivery's context. */
export async function lotFormLoader({ params, request }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const url = new URL(request.url);
  const [{ lots }, { deliveries }, { callOffs }, { contracts }, locations] = await Promise.all([
    api.get<{ lots: Lot[] }>(`/lots?direction=${direction}`),
    api.get<{ deliveries: Delivery[] }>(`/deliveries?direction=${direction}`),
    api.get<{ callOffs: CallOff[] }>(`/call-offs?direction=${direction}`),
    api.get<{ contracts: ContractSummary[] }>(`/contracts?direction=${direction}`),
    api.get<{ options: StorageLocationOption[] }>('/plants/storage-location-options'),
  ]);
  const contractsWithItems: ContractWithItems[] = await Promise.all(
    contracts.map(async (c) => ({
      ...c,
      items: (await api.get<{ items: ContractItem[] }>(`/contracts/${c.id}/items`)).items,
    }))
  );
  const lot = params.lotId ? (lots.find((l) => l.id === params.lotId) ?? null) : null;
  if (params.lotId && !lot) throw data('Not found', { status: 404 });
  const [quality, penalty] = lot
    ? await Promise.all([
        api.get<ActiveQuality>(`/lots/${lot.id}/active-quality`),
        api.get<{ penalty: LotPenaltyView | null }>(`/lots/${lot.id}/penalty`),
      ])
    : [null, null];
  const savedId = url.searchParams.get('saved');
  return {
    direction,
    lot,
    lots,
    deliveries,
    callOffs,
    contracts: contractsWithItems,
    locations: locations.options,
    quality,
    /** The lot's impurity penalty, rejection-limit warning and decision (null without a schedule). */
    penalty: penalty?.penalty ?? null,
    /** Save & add another: the delivery to start with, and the lot just saved. */
    deliveryId: url.searchParams.get('delivery') ?? '',
    savedNumber: lots.find((l) => l.id === savedId)?.number ?? null,
  };
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** The list a `<list>/new` form was opened from: its own address without the `/new`. */
export function listUrlOf(request: Request): string {
  return new URL(request.url).pathname.replace(/\/new\/?$/, '');
}

export async function callOffsAction({ request, params }: ActionFunctionArgs) {
  sideOf(params);
  const form = await request.formData();
  const [contractId = '', itemId = ''] = text(form, 'contractItem').split('|');
  const result = await api.post('/call-offs', {
    contractId,
    itemId,
    quantity: text(form, 'quantity'),
    unit: text(form, 'unit'),
    quantityBasis: text(form, 'quantityBasis'),
    quantityBasisElement: text(form, 'quantityBasisElement'),
    callOffDate: text(form, 'callOffDate'),
    postingDate: text(form, 'postingDate'),
  });
  if (!result.ok) return { errors: result.errors };
  return redirect(listUrlOf(request));
}

export async function deliveriesAction({ request, params }: ActionFunctionArgs) {
  sideOf(params);
  const form = await request.formData();
  const result = await api.post('/deliveries', {
    callOffId: text(form, 'callOffId'),
    deliveryDate: text(form, 'deliveryDate'),
    containerType: text(form, 'containerType'),
    postingDate: text(form, 'postingDate'),
    ...referencesBody(form),
    ...declaredBody(form),
  });
  if (!result.ok) return { errors: result.errors };
  return redirect(listUrlOf(request));
}

/** The JSON body of a lot from the form's fields. */
function lotBody(form: FormData) {
  const elements: { element: string; percentage: string }[] = [];
  for (let n = 0; n < 40; n++) {
    const element = text(form, `element.${n}.element`);
    const percentage = text(form, `element.${n}.percentage`);
    if (element || percentage) elements.push({ element, percentage });
  }
  return {
    deliveryId: text(form, 'deliveryId'),
    nww: text(form, 'nww'),
    unit: text(form, 'unit'),
    h2oPct: text(form, 'h2oPct'),
    ndw: text(form, 'ndw') || undefined,
    storageLocationId: text(form, 'storageLocationId'),
    deliveryDate: text(form, 'deliveryDate'),
    postingDate: text(form, 'postingDate'),
    elements,
  };
}

/** After saving: back to the list, or (Save & add another) a fresh form for the same delivery. */
function afterSave(direction: Direction, form: FormData, lotId: string) {
  if (text(form, 'intent') === 'add') {
    const delivery = encodeURIComponent(text(form, 'deliveryId'));
    return redirect(`${lotsUrl(direction, 'new')}?delivery=${delivery}&saved=${lotId}`);
  }
  return redirect(lotsUrl(direction));
}

export async function lotsAction({ request, params }: ActionFunctionArgs) {
  const direction = sideOf(params);
  const form = await request.formData();
  const result = await api.post<{ id: string }>('/lots', lotBody(form));
  if (!result.ok) return { errors: result.errors };
  return afterSave(direction, form, result.data.id);
}

export async function lotUpdateAction({ request, params }: ActionFunctionArgs) {
  const direction = sideOf(params);
  const form = await request.formData();
  if (text(form, 'intent') === 'rejection-decision') {
    // the buyer's reject / accept decision (story 6b1e8e1a): stay on the lot
    const decided = await api.post(
      `/lots/${encodeURIComponent(params.lotId ?? '')}/rejection-decision`,
      {
        decision: text(form, 'decision'),
        extraCosts: text(form, 'extraCosts'),
        note: text(form, 'note'),
        postingDate: text(form, 'postingDate'),
      }
    );
    if (!decided.ok) return { rejectionErrors: decided.errors };
    return redirect(new URL(request.url).pathname);
  }
  const result = await api.put<{ id: string }>(
    `/lots/${encodeURIComponent(params.lotId ?? '')}`,
    lotBody(form)
  );
  if (!result.ok) return { errors: result.errors };
  return afterSave(direction, form, result.data.id);
}
