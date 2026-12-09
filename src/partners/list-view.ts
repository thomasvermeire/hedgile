import type { ListRules } from '../ui/list-view';
import { partnerAddress, type Partner } from './partners';

/**
 * Vendors and customers carry no created date; the number (V000001, C000001) is generated in
 * creation order and never changes, so the newest partner is the one with the highest number.
 */
export const partnerRules: ListRules<Partner> = {
  searchText: (p) => [p.number, p.name, partnerAddress(p), p.contactPerson, p.vatNumber],
  selects: { country: (p) => p.country },
  dateOf: (p) => p.number,
  stampOf: (p) => p.number,
};
