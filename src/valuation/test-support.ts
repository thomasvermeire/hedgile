/** Helpers shared by the valuation tests (not shipped: only tests import this). */
import { createContract } from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import { generatePricingLines, listMetalPricingLines } from '../hedging/hedging.server';
import { COBALT_REF, hedgileWithQuoteTable, NICKEL_REF } from '../hedging/test-support';
import { createApp } from '../server/app';
import type { Tenant } from '../tenancy/tenant';
import { createTestEnv, signedInCookie } from '../test/context';
import type { TestDb } from '../test/db';
import {
  MAY_2019_COBALT_QUOTES,
  MAY_2019_NICKEL_QUOTES,
  WORKBOOK_EVENTS,
} from './fixtures/workbook';

/** The workbook's valuation date. */
export const RUN_DATE = '2019-05-05';

/** Adds the quotes of May 2019 of the workbook's Metal Quote Table (posted on their own date). */
export async function loadMay2019Quotes(db: TestDb): Promise<void> {
  for (const [ref, quotes] of [
    [NICKEL_REF, MAY_2019_NICKEL_QUOTES],
    [COBALT_REF, MAY_2019_COBALT_QUOTES],
  ] as const) {
    for (const [date, value] of quotes) {
      await db.execute(
        `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date)
         VALUES ($1, 'org_hedgile', $2, $3, $4, 'upload', $3)`,
        [`prc_${ref}_${date}`, ref, date, value]
      );
    }
  }
}

type Doc = keyof typeof WORKBOOK_EVENTS;

export interface WorkbookContract {
  contractId: string;
  nickelLineId: string;
  cobaltLineId: string;
}

export interface WorkbookScenario {
  tenant: Tenant;
  purchase: WorkbookContract;
  sale: WorkbookContract;
}

/**
 * P118317 (purchase) and S118360 (sales order) of the workbook as contracts, with the hedging lines of their
 * FINAL quotational periods: nickel on January 2019 (the delivery month plus one), cobalt on April 2019.
 * The contract creation event books the typical analysis (46 % H2O, 40 % Ni, 4 % Co) on 18/11/2018. The final
 * event (the last row of the sheet: the final analysis, 355 000 kg of nickel become 362 257.49) is posted on
 * `finalPostingDate` and replaces those lines (reversal lines plus new lines); `null` leaves it out. The
 * workbook's provisional invoice events price the provisional QP only and create no hedging line.
 */
export async function workbookScenario(
  db: TestDb,
  options: { finalPostingDate?: string | null } = {}
): Promise<WorkbookScenario> {
  const tenant = await hedgileWithQuoteTable(db);
  await loadMay2019Quotes(db);
  const finalPostingDate =
    options.finalPostingDate === undefined ? '2019-05-02' : options.finalPostingDate;

  const build = async (doc: Doc): Promise<WorkbookContract> => {
    const events = WORKBOOK_EVENTS[doc];
    const first = events[0];
    const last = events[events.length - 1];
    if (!first || !last) throw new Error(`No events for ${doc}`);
    const contractId = await createContract(
      tenant,
      sampleContract({
        direction: doc === 'PO' ? 'purchase' : 'sales',
        partnerId: doc === 'PO' ? 'bp_glencore' : 'bp_traxys_fe',
        startDate: first.documentDate,
        endDate: '2019-12-31',
        deliveryDate: first.deliveryDate,
        items: [
          {
            materialId: 'mat_m0001',
            quantity: String(Math.round(first.quantityKgProduct * 100000) / 100000),
            unit: 'kg',
            pricing: [
              {
                metalReferenceId: NICKEL_REF,
                payablePct: String(Math.round(first.payableNi * 100)),
                qpRule: 'month_average',
                qpOffset: 1,
              },
              {
                metalReferenceId: COBALT_REF,
                payablePct: String(Math.round(first.payableCo * 100)),
                qpRule: 'fixed_month',
                qpMonth: last.metal2.qpMonth,
              },
            ],
          },
        ],
      }),
      first.documentDate
    );
    const lines = await listMetalPricingLines(tenant, { contractId, kind: 'final' });
    const nickelLineId = lines.find((l) => l.metal === 'Nickel')?.id ?? '';
    const cobaltLineId = lines.find((l) => l.metal === 'Cobalt')?.id ?? '';
    if (finalPostingDate !== null) {
      await generatePricingLines(tenant, [
        {
          pricingLineId: nickelLineId,
          quantityKgMetal: String(last.quantityKgMetal1),
          eventDate: last.deliveryDate,
          postingDate: finalPostingDate,
        },
        {
          pricingLineId: cobaltLineId,
          quantityKgMetal: String(last.quantityKgMetal2),
          eventDate: last.deliveryDate,
          postingDate: finalPostingDate,
        },
      ]);
    }
    return { contractId, nickelLineId, cobaltLineId };
  };

  return { tenant, purchase: await build('PO'), sale: await build('SO') };
}

/** The real app on the given database, with its background work queued for the test to start. */
export async function appOn(db: TestDb, now = '2026-12-08T10:00:00.000Z') {
  const queued: Array<() => Promise<unknown>> = [];
  const env = createTestEnv();
  const app = createApp({
    db: () => db,
    now: () => new Date(now),
    runInBackground: (task) => {
      queued.push(task);
    },
  });
  const cookie = await signedInCookie(env, 'u_hedge', 'org_hedgile');
  return {
    app,
    env,
    cookie,
    queued,
    /** Starts everything the app handed to the background and waits for it. */
    async flush(): Promise<void> {
      while (queued.length > 0) await (queued.shift() as () => Promise<unknown>)();
    },
  };
}
