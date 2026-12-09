/** The search, filter and order rules of the Quality lists (see src/ui/list-view.ts). Browser-safe. */
import type { ListRules } from '../ui/list-view';
import {
  certificateKindLabels,
  type Analysis,
  type Certificate,
  type InspectionLot,
} from './analysis';

export const inspectionLotRules: ListRules<InspectionLot> = {
  searchText: (i) => [i.number, i.externalNumber, i.deliveryNumber, i.lotNumber, i.inspector],
  selects: { delivery: (i) => i.deliveryId, inspector: (i) => i.inspector },
  dateOf: (i) => i.inspectionDate,
  stampOf: (i) => i.systemDate,
};

export const analysisRules: ListRules<Analysis> = {
  searchText: (a) => [a.lotNumber, a.stageCode, a.stageName, ...a.elements.map((e) => e.element)],
  selects: { lot: (a) => a.lotId, stage: (a) => a.stageId },
  dateOf: (a) => a.analysisDate,
  stampOf: (a) => a.systemDate,
};

export const certificateRules: ListRules<Certificate> = {
  searchText: (c) => [
    c.number,
    c.externalNumber,
    certificateKindLabels[c.kind],
    c.inspectionLotNumber,
    c.lotNumber,
    c.issuer,
  ],
  selects: { kind: (c) => c.kind, inspectionLot: (c) => c.inspectionLotId },
  dateOf: (c) => c.issuedDate,
  stampOf: (c) => c.systemDate,
};
