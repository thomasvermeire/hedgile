import { data, redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import type { ContractItem, ContractSummary, Direction } from '../contracts/contracts';
import type { StorageLocationOption } from '../master-data/plants';
import { api } from '../web/api';
import type { CallOff, Delivery, Lot } from './deliveries';

/** `purchasing` and `sales` in the address are the two sides of the process. */
export function sideOf(params: { side?: string | undefined }): Direction {
  // The Inbound Delivery menu entry has no side in its address: it is purchasing.
  if (params.side === 'purchasing' || params.side === undefined) return 'purchase';
  if (params.side === 'sales') return 'sales';
  throw data('Not found', { status: 404 });
}

export function sideSlug(direction: Direction): 'purchasing' | 'sales' {
  return direction === 'purchase' ? 'purchasing' : 'sales';
}

export interface ContractWithItems extends ContractSummary {
  items: ContractItem[];
}

export async function callOffsLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const [{ callOffs }, { contracts }] = await Promise.all([
    api.get<{ callOffs: CallOff[] }>(`/call-offs?direction=${direction}`),
    api.get<{ contracts: ContractSummary[] }>(`/contracts?direction=${direction}`),
  ]);
  const contractsWithItems = await Promise.all(
    contracts.map(async (c) => ({
      ...c,
      items: (await api.get<{ items: ContractItem[] }>(`/contracts/${c.id}/items`)).items,
    }))
  );
  return { direction, callOffs, contracts: contractsWithItems };
}

export async function deliveriesLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  const [{ deliveries }, { callOffs }] = await Promise.all([
    api.get<{ deliveries: Delivery[] }>(`/deliveries?direction=${direction}`),
    api.get<{ callOffs: CallOff[] }>(`/call-offs?direction=${direction}`),
  ]);
  return { direction, deliveries, callOffs };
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

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

export async function callOffsAction({ request, params }: ActionFunctionArgs) {
  const direction = sideOf(params);
  const form = await request.formData();
  const [contractId = '', itemId = ''] = text(form, 'contractItem').split('|');
  const result = await api.post('/call-offs', {
    contractId,
    itemId,
    quantity: text(form, 'quantity'),
    unit: text(form, 'unit'),
    callOffDate: text(form, 'callOffDate'),
    postingDate: text(form, 'postingDate'),
  });
  if (!result.ok) return { errors: result.errors };
  return redirect(`/process/${sideSlug(direction)}/call-offs`);
}

export async function deliveriesAction({ request, params }: ActionFunctionArgs) {
  const direction = sideOf(params);
  const form = await request.formData();
  const result = await api.post('/deliveries', {
    callOffId: text(form, 'callOffId'),
    deliveryDate: text(form, 'deliveryDate'),
    containerType: text(form, 'containerType'),
    postingDate: text(form, 'postingDate'),
  });
  if (!result.ok) return { errors: result.errors };
  return redirect(`/process/${sideSlug(direction)}/deliveries`);
}

export async function lotsAction({ request, params }: ActionFunctionArgs) {
  const direction = sideOf(params);
  const form = await request.formData();
  const elements: { element: string; percentage: string }[] = [];
  for (let n = 0; n < 10; n++) {
    const element = text(form, `element.${n}.element`);
    const percentage = text(form, `element.${n}.percentage`);
    if (element || percentage) elements.push({ element, percentage });
  }
  const result = await api.post('/lots', {
    deliveryId: text(form, 'deliveryId'),
    nww: text(form, 'nww'),
    unit: text(form, 'unit'),
    h2oPct: text(form, 'h2oPct'),
    ndw: text(form, 'ndw') || undefined,
    storageLocationId: text(form, 'storageLocationId'),
    deliveryDate: text(form, 'deliveryDate'),
    postingDate: text(form, 'postingDate'),
    elements,
  });
  if (!result.ok) return { errors: result.errors };
  return redirect(`/process/${sideSlug(direction)}/lots`);
}
