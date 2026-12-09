/** A contract as the "Contracts" / "Used in contracts" cards of a partner or material show it. */
export interface RelatedContract {
  id: string;
  number: string;
  direction: 'purchase' | 'sales';
  status: 'open' | 'closed';
  /** The vendor (purchase) or customer (sales) of the contract. */
  partnerName: string;
  /** Material names of the contract's items (all of them, or just the one asked for). */
  materials: string[];
  startDate: string;
  endDate: string;
  /** The ordered quantity with its unit, e.g. "1,200 mt"; per unit when the items differ. */
  quantity: string;
  /** What the lots delivered so far (NWW), in the contract's unit when it has one. */
  delivered: string;
}
