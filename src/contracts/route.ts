import { redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import type { Material } from '../master-data/materials';
import type { Partner } from '../partners/partners';
import { api } from '../web/api';
import {
  directionLabels,
  partnerRoleOf,
  type ContractDetail,
  type ContractSummary,
  type Direction,
} from './contracts';

export interface ReferenceOption {
  id: string;
  metal: string;
  name: string;
}

/** Client loader of a contracts page: the list, and the contract being edited with the pickers. */
export function contractsLoader(direction: Direction) {
  return async function loader({ request }: LoaderFunctionArgs) {
    const url = new URL(request.url);
    const editId = url.searchParams.get('edit');
    const creating = url.searchParams.has('new');
    const { contracts } = await api.get<{ contracts: ContractSummary[] }>(
      `/contracts?direction=${direction}`
    );
    const editing = editId
      ? await api.get<ContractDetail>(`/contracts/${encodeURIComponent(editId)}`)
      : null;
    let pickers: {
      partners: Partner[];
      materials: Material[];
      references: ReferenceOption[];
    } | null = null;
    if (creating || editing) {
      const [{ partners }, { materials }, { references }] = await Promise.all([
        api.get<{ partners: Partner[] }>(`/partners?role=${partnerRoleOf[direction]}`),
        api.get<{ materials: Material[] }>('/materials'),
        api.get<{ references: ReferenceOption[] }>('/contracts/references'),
      ]);
      pickers = { partners, materials, references };
    }
    return { contracts, editing, creating, pickers, direction };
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
  const lines = rows(form, 'quality', ['element', 'basis', 'percentage', 'minPct', 'maxPct']);
  return lines.length > 0 ? lines : undefined;
}

/** The JSON body of a contract from its form (blank rows are left out). */
export function contractBody(form: FormData, direction: Direction) {
  return {
    direction,
    partnerId: text(form, 'partnerId'),
    startDate: text(form, 'startDate'),
    endDate: text(form, 'endDate'),
    currency: text(form, 'currency'),
    provisionalPct: text(form, 'provisionalPct') || undefined,
    spotExchangeRate: text(form, 'spotExchangeRate') || undefined,
    deliveryDate: text(form, 'deliveryDate'),
    fixedCosts: text(form, 'fixedCosts'),
    freightReimbursement: text(form, 'freightReimbursement'),
    postingDate: text(form, 'postingDate'),
    charges: rows(form, 'charge', ['code', 'amountPerWmt']),
    containerLimits: rows(form, 'limit', ['containerType', 'maxWmt']),
    items: [
      {
        materialId: text(form, 'materialId'),
        quantity: text(form, 'quantity'),
        unit: text(form, 'unit'),
        tolerancePct: text(form, 'tolerancePct') || undefined,
        qualitySpec: text(form, 'qualitySpec'),
        quality: qualityRows(form),
        pricing: rows(form, 'pricing', [
          'metalReferenceId',
          'payablePct',
          'qpRule',
          'qpN',
          'qpOffset',
          'qpMonth',
        ]).map((p) => ({
          metalReferenceId: p.metalReferenceId,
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

/** Client action of a contracts page: create, or update when the form carries an id. */
export function contractsAction(direction: Direction) {
  return async function action({ request }: ActionFunctionArgs) {
    const form = await request.formData();
    const id = text(form, 'id');
    const body = contractBody(form, direction);
    const result = id
      ? await api.put<{ id: string }>(`/contracts/${encodeURIComponent(id)}`, body)
      : await api.post<{ id: string }>('/contracts', body);
    if (!result.ok) return { errors: result.errors };
    return redirect(`/process/${directionLabels[direction].menu}/contracts/${result.data.id}`);
  };
}
