import { data, redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import { sideOf } from '../deliveries/route';
import type { Material } from '../master-data/materials';
import type { Partner } from '../partners/partners';
import { api } from '../web/api';
import { directionLabels, partnerRoleOf, type ContractListRow, type Direction } from './contracts';
import type { ContractPickers } from './ContractForm';
import type { ContractOverview } from './overview';

export interface ReferenceOption {
  id: string;
  metal: string;
  name: string;
}

async function loadPickers(direction: Direction): Promise<ContractPickers> {
  const [{ partners }, { materials }, { references }] = await Promise.all([
    api.get<{ partners: Partner[] }>(`/partners?role=${partnerRoleOf[direction]}`),
    api.get<{ materials: Material[] }>('/materials'),
    api.get<{ references: ReferenceOption[] }>('/contracts/references'),
  ]);
  return { partners, materials, references };
}

/** Client loader of the contracts list. */
export function contractsLoader(direction: Direction) {
  return async function loader() {
    const { contracts } = await api.get<{ contracts: ContractListRow[] }>(
      `/contracts?direction=${direction}`
    );
    return { contracts, direction };
  };
}

/** Client loader of `contracts/new`: the pickers of the form. */
export async function contractNewLoader({ params }: LoaderFunctionArgs) {
  const direction = sideOf(params);
  return { direction, pickers: await loadPickers(direction) };
}

/** Client loader of a saved contract: its overview, the form pickers and its latest value. */
export async function contractLoader({ params }: LoaderFunctionArgs) {
  if (!params.contractId) throw data('Not found', { status: 404 });
  const id = encodeURIComponent(params.contractId);
  const overview = await api.get<ContractOverview>(`/contracts/${id}/overview`);
  const direction = overview.contract.direction;
  const [pickers, { snapshots }] = await Promise.all([
    loadPickers(direction),
    api.get<{ snapshots: { totalValue: string; currency: string }[] }>(
      `/snapshots/contracts/${id}`
    ),
  ]);
  const latest = snapshots[snapshots.length - 1];
  return {
    overview,
    pickers,
    contractValue: latest ? { total: latest.totalValue, currency: latest.currency } : null,
  };
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

/** Rows `<prefix>.<n>.<field>` of the form that have at least one field filled. */
function rows(form: FormData, prefix: string, fields: string[]): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (let n = 0; n < 20; n++) {
    const row: Record<string, string> = {};
    for (const field of fields) row[field] = text(form, `${prefix}.${n}.${field}`);
    if (Object.values(row).some(Boolean)) out.push(row);
  }
  return out;
}

/** The quality lines of the form (typical % with min and max); undefined keeps the typical analysis. */
function qualityRows(form: FormData) {
  // A row with only its element and basis (the moisture row of a contract that has none) is blank.
  const lines = rows(form, 'quality', [
    'element',
    'basis',
    'percentage',
    'minPct',
    'maxPct',
    'contractualPct',
  ]).filter((l) => l.percentage || l.minPct || l.maxPct || l.contractualPct);
  return lines.length > 0 ? lines : undefined;
}

/** The JSON body of a contract from its form (blank rows are left out). */
export function contractBody(form: FormData, direction: Direction) {
  return {
    direction,
    partnerId: text(form, 'partnerId'),
    externalNumber: text(form, 'externalNumber'),
    ourReference: text(form, 'ourReference'),
    expectedDeliveryMonth: text(form, 'expectedDeliveryMonth'),
    expectedShipmentMonth: text(form, 'expectedShipmentMonth'),
    paymentDaysProvisional: text(form, 'paymentDaysProvisional'),
    paymentDaysFinal: text(form, 'paymentDaysFinal'),
    freightReimbursementCap: text(form, 'freightReimbursementCap'),
    holdingTitleDate: text(form, 'holdingTitleDate'),
    incoterm: text(form, 'incoterm'),
    incotermPlace: text(form, 'incotermPlace'),
    incotermVersion: text(form, 'incotermVersion'),
    contractType: text(form, 'contractType'),
    startDate: text(form, 'startDate'),
    endDate: text(form, 'endDate'),
    currency: text(form, 'currency'),
    provisionalPct: text(form, 'provisionalPct') || undefined,
    spotExchangeRate: text(form, 'spotExchangeRate') || undefined,
    deliveryDate: text(form, 'deliveryDate'),
    fixedCosts: text(form, 'fixedCosts'),
    freightReimbursement: text(form, 'freightReimbursement'),
    postingDate: text(form, 'postingDate'),
    // A row is a charge once it has a code or a cost (the basis and currency selects are never empty).
    charges: rows(form, 'charge', [
      'code',
      'amountPerWmt',
      'unitBasis',
      'direction',
      'element',
      'currency',
    ]).filter((c) => c.code || c.amountPerWmt),
    // Other pricing conditions (lump sums): a row is sent once it has a description or an amount.
    otherConditions: rows(form, 'other', ['description', 'direction', 'amount', 'currency']).filter(
      (o) => o.description || o.amount
    ),
    // The impurity penalty schedule: a row is sent once it has an element, a free limit or a rate.
    penalties: rows(form, 'penalty', [
      'elements',
      'unit',
      'freeLimit',
      'step',
      'ratePerStep',
      'currency',
      'rateBasis',
      'rejectionLimit',
      'proRata',
      'cap',
      'itemLineNo',
    ]).filter((p) => p.elements || p.freeLimit || p.ratePerStep),
    containerLimits: rows(form, 'limit', ['containerType', 'maxWmt']),
    items: [
      {
        materialId: text(form, 'materialId'),
        quantity: text(form, 'quantity'),
        unit: text(form, 'unit'),
        tolerancePct: text(form, 'tolerancePct') || undefined,
        toleranceOption: text(form, 'toleranceOption'),
        quantityBasis: text(form, 'quantityBasis'),
        quantityBasisElement: text(form, 'quantityBasisElement'),
        originCountry: text(form, 'originCountry'),
        originText: text(form, 'originText'),
        qualitySpec: text(form, 'qualitySpec'),
        quality: qualityRows(form),
        pricing: rows(form, 'pricing', [
          'metalReferenceId',
          'payablePct',
          'qpRule',
          'qpN',
          'qpOffset',
          'qpMonth',
          'kind',
          'qpEvent',
        ]).map((p) => ({
          metalReferenceId: p.metalReferenceId,
          // final is what the server assumes when the kind is left out
          kind: p.kind === 'provisional' ? 'provisional' : undefined,
          qpEvent: p.qpEvent || undefined,
          payablePct: p.payablePct,
          qpRule: p.qpRule,
          qpN: p.qpN ? Number(p.qpN) : undefined,
          qpOffset: p.qpOffset ? Number(p.qpOffset) : undefined,
          qpMonth: p.qpMonth || undefined,
        })),
      },
    ],
  };
}

/** Client action of the contract record page: create, or update the contract in the address. */
export async function contractSaveAction({ request, params }: ActionFunctionArgs) {
  const direction = sideOf(params);
  const form = await request.formData();
  const id = params.contractId ?? '';
  const body = contractBody(form, direction);
  const result = id
    ? await api.put<{ id: string }>(`/contracts/${encodeURIComponent(id)}`, body)
    : await api.post<{ id: string }>('/contracts', body);
  if (!result.ok) return { errors: result.errors };
  return redirect(`/process/${directionLabels[direction].menu}/contracts/${result.data.id}`);
}
