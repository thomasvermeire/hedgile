import type { Material } from '../master-data/materials';
import type { Partner } from '../partners/partners';
import type { ReferenceOption } from './route';

/**
 * What the contract pages offer in their selects: the partners of the contract's side, the materials
 * and the metal references. A new and a saved contract are both drawn by the shared `ContractLayout`
 * (see `ContractOverviewPage.tsx`); `contractBody` in `route.ts` reads what they post.
 */
export interface ContractPickers {
  partners: Partner[];
  materials: Material[];
  references: ReferenceOption[];
}
