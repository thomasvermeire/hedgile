/**
 * Certificates as they arrive: a certificate of inspection (CoI) or of analysis (CoA) names the
 * client, the client reference (our contract's number at the counterparty) and the inspection.
 * `linkCertificate` proposes the delivery (asking when unsure); `registerCertificate` turns a
 * confirmed certificate into an inspection lot, the analyses (CoA) and one certificate per lot.
 */
import { z } from 'zod';
import { listLots } from '../deliveries/deliveries.server.js';
import { proposeLinks } from '../linking/linking.server.js';
import type { LinkResult } from '../linking/linking.js';
import { isIsoDate } from '../posting/dates.js';
import { decimalString } from '../units/decimal.js';
import type { Tenant } from '../tenancy/tenant.js';
import { certificateKinds, type InspectionLot } from './analysis.js';
import {
  createAnalysis,
  createCertificate,
  createInspectionLot,
  listCertificates,
  listInspectionLots,
  QualityInputError,
} from './analysis.server.js';
import { getDelivery } from '../deliveries/deliveries.server.js';

export interface CertificateReferences {
  kind: 'COI' | 'COA';
  /** Who the certificate is issued to; must be this organisation. */
  client?: string | null;
  /** The client reference: the contract number as the counterparty knows it (P118317). */
  clientReference?: string | null;
  /** The inspection number (MM/52651). */
  inspectionNumber?: string | null;
  /** The user's answers to an earlier question. */
  contractId?: string | null;
  deliveryId?: string | null;
}

export interface CertificateLink {
  link: LinkResult;
  /** The inspection already registered under that number on the proposed delivery, if any. */
  inspection: InspectionLot | null;
}

/** An inspection lot of the delivery that carries this inspection number. */
export async function findInspectionLot(
  tenant: Tenant,
  deliveryId: string,
  inspectionNumber: string
): Promise<InspectionLot | null> {
  const wanted = inspectionNumber.trim().toUpperCase();
  const all = await listInspectionLots(tenant, { deliveryId });
  return all.find((i) => i.externalNumber?.trim().toUpperCase() === wanted) ?? null;
}

/**
 * Link a certificate: client, client reference and inspection number decide the contract and the delivery.
 * When they do not fit one open delivery the result is the question Laimon asks, with the open deliveries.
 */
export async function linkCertificate(
  tenant: Tenant,
  refs: CertificateReferences
): Promise<CertificateLink> {
  const link = await proposeLinks(tenant, {
    kind: refs.kind === 'COI' ? 'certificate_of_inspection' : 'certificate_of_analysis',
    clientName: refs.client ?? null,
    contractReference: refs.clientReference ?? null,
    inspectionNumber: refs.inspectionNumber ?? null,
    contractId: refs.contractId ?? null,
    deliveryId: refs.deliveryId ?? null,
  });
  const delivery = link.delivery;
  const inspection =
    delivery && refs.inspectionNumber
      ? await findInspectionLot(tenant, delivery.id, refs.inspectionNumber)
      : null;
  return { link, inspection };
}

const optionalText = z
  .union([z.string().trim().max(60), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

/** A confirmed certificate. For a CoA: the quality stage and the assays per lot. */
export const certificateIntakeInput = z
  .object({
    deliveryId: z.string().trim().min(1, 'Choose a delivery'),
    kind: z.enum(certificateKinds),
    /** The number printed on the certificate. */
    certificateNumber: z.string().trim().min(1, 'Enter the certificate number').max(60),
    inspectionNumber: optionalText,
    issuer: z.string().trim().min(1, 'Enter the issuer or inspector').max(120),
    issuedDate: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    inspectionDate: z
      .string()
      .trim()
      .refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)')
      .optional(),
    stageId: z.string().trim().min(1).optional(),
    lots: z
      .array(
        z.object({
          lotNo: z.number().int().min(1),
          elements: z
            .array(
              z.object({
                element: z.string().trim().min(1).max(10),
                percentage: decimalString.refine((v) => Number(v) >= 0 && Number(v) <= 100, {
                  message: 'Enter a percentage between 0 and 100',
                }),
              })
            )
            .min(1),
        })
      )
      .max(200)
      .optional(),
  })
  .superRefine((c, ctx) => {
    if (c.kind === 'COA' && !c.stageId) {
      ctx.addIssue({
        code: 'custom',
        path: ['stageId'],
        message: 'Choose the quality stage of this analysis',
      });
    }
    if (c.kind === 'COA' && !c.lots?.length) {
      ctx.addIssue({ code: 'custom', path: ['lots'], message: 'Enter the assays per lot' });
    }
  });
export type CertificateIntakeInput = z.input<typeof certificateIntakeInput>;

export interface RegisteredCertificate {
  inspectionLotId: string;
  /** False when an inspection registered under the same number was reused. */
  inspectionCreated: boolean;
  analysisIds: string[];
  certificateIds: string[];
}

/**
 * Register a confirmed certificate against a delivery: the inspection lot (reused when the number is
 * known), for a CoA one analysis per lot under the chosen stage, and one certificate per lot of the
 * delivery. Everything is checked before the first write; refuses a delivery that is not the
 * organisation's, without lots, or a certificate number already registered.
 */
export async function registerCertificate(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<RegisteredCertificate> {
  const input = certificateIntakeInput.parse(rawInput);
  const delivery = await getDelivery(tenant, input.deliveryId);
  if (!delivery) throw new QualityInputError('deliveryId', 'Choose one of your deliveries');
  const lots = await listLots(tenant, { deliveryId: delivery.id });
  if (lots.length === 0) {
    throw new QualityInputError(
      'deliveryId',
      `Delivery ${delivery.number} has no lots to certify yet`
    );
  }
  const known = (await listCertificates(tenant, { contractId: delivery.contractId })).find(
    (c) =>
      c.kind === input.kind &&
      c.externalNumber?.toUpperCase() === input.certificateNumber.toUpperCase()
  );
  if (known) {
    throw new QualityInputError(
      'certificateNumber',
      `Certificate ${input.certificateNumber} is already registered as ${known.number}`
    );
  }

  // Which lot each CoA line is for: the lot's position in the delivery (Lot 02 is <delivery>/2).
  const byNo = new Map(lots.map((l) => [Number(l.number.split('/').pop()), l]));
  const analysed = (input.lots ?? []).map((entry) => {
    const lot = byNo.get(entry.lotNo);
    if (!lot) {
      throw new QualityInputError(
        'lots',
        `Lot ${String(entry.lotNo).padStart(2, '0')} is not a lot of delivery ${delivery.number}`
      );
    }
    return { lot, entry };
  });
  if (new Set(analysed.map((a) => a.lot.id)).size !== analysed.length) {
    throw new QualityInputError('lots', 'Each lot once per certificate');
  }
  if (input.kind === 'COA' && input.stageId) {
    const taken = await tenant.db.query<{ lotNumber: string }>(
      `SELECT l.number AS "lotNumber" FROM analyses a JOIN lots l ON l.id = a.lot_id
        WHERE a.organisation_id = $1 AND a.stage_id = $2 AND a.lot_id = ANY($3::text[])`,
      [tenant.organisationId, input.stageId, analysed.map((a) => a.lot.id)]
    );
    if (taken.length > 0) {
      throw new QualityInputError(
        'stageId',
        `Lot ${taken.map((t) => t.lotNumber).join(', ')} already has an analysis in this stage`
      );
    }
  }

  // A certificate of inspection is itself numbered with the inspection number.
  const inspectionNumber =
    input.inspectionNumber ?? (input.kind === 'COI' ? input.certificateNumber : null);
  const existing = inspectionNumber
    ? await findInspectionLot(tenant, delivery.id, inspectionNumber)
    : null;
  const inspectionLotId =
    existing?.id ??
    (await createInspectionLot(
      tenant,
      {
        deliveryId: delivery.id,
        inspector: input.issuer,
        inspectionDate: input.inspectionDate ?? input.issuedDate,
        externalNumber: inspectionNumber,
      },
      postingDate
    ));

  const analysisIds: string[] = [];
  const analysisOf = new Map<string, string>();
  if (input.kind === 'COA') {
    for (const { lot, entry } of analysed) {
      const id = await createAnalysis(
        tenant,
        {
          lotId: lot.id,
          stageId: input.stageId,
          inspectionLotId,
          analysisDate: input.issuedDate,
          elements: entry.elements.map((e) => ({ ...e, basis: 'NDW' })),
        },
        postingDate
      );
      analysisIds.push(id);
      analysisOf.set(lot.id, id);
    }
  }
  const certified = input.kind === 'COA' ? analysed.map((a) => a.lot) : lots;
  const certificateIds: string[] = [];
  for (const lot of certified) {
    certificateIds.push(
      await createCertificate(
        tenant,
        {
          inspectionLotId,
          lotId: lot.id,
          analysisId: analysisOf.get(lot.id) ?? null,
          kind: input.kind,
          issuer: input.issuer,
          issuedDate: input.issuedDate,
          externalNumber: input.certificateNumber,
        },
        postingDate
      )
    );
  }
  return { inspectionLotId, inspectionCreated: !existing, analysisIds, certificateIds };
}
