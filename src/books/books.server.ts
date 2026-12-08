import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { today as todayUtc } from '../posting/dates.js';
import { requireAdmin, type Tenant } from '../tenancy/tenant.js';
import { findElement } from './elements.js';
import type { BookMetal } from './book-metal.js';
import { periodInput, unitsInput, type UnitsInput } from './inputs.js';
import { defaultUom } from './lists.js';

import {
  checkPeriod,
  defaultPeriod,
  isActiveOn,
  type Period,
  type PeriodDraft,
  type PeriodProblem,
} from './periods.js';

export { periodInput, unitsInput };
export type { BookMetal, UnitsInput };

/** A rule of the Books settings was broken; `field` names the form field when there is one. */
export class BooksError extends Error {
  constructor(
    message: string,
    readonly field: string = 'form'
  ) {
    super(message);
    this.name = 'BooksError';
  }
}

function fail(problem: PeriodProblem): never {
  throw new BooksError(problem.message, problem.field);
}

interface BookMetalRow {
  id: string;
  metalId: string;
  symbol: string;
  name: string;
  baseUom: string;
  baseCurrency: string;
}

interface PeriodRow extends Period {
  bookMetalId: string;
}

/** The organisation's book metals with their periods, ordered by atomic number. */
export async function listBookMetals(tenant: Tenant, now: Date = new Date()): Promise<BookMetal[]> {
  const date = todayUtc(now);
  const [metals, periods] = await Promise.all([
    tenant.db.query<BookMetalRow>(
      `SELECT b.id, b.metal_id AS "metalId", m.symbol, m.name,
              b.base_uom AS "baseUom", b.base_currency AS "baseCurrency"
       FROM book_metals b JOIN metals m ON m.id = b.metal_id AND m.organisation_id = b.organisation_id
       WHERE b.organisation_id = $1`,
      [tenant.organisationId]
    ),
    tenant.db.query<PeriodRow>(
      `SELECT id, book_metal_id AS "bookMetalId", status, valid_from AS "validFrom", valid_to AS "validTo"
       FROM book_metal_periods WHERE organisation_id = $1 ORDER BY valid_from, id`,
      [tenant.organisationId]
    ),
  ]);
  return metals
    .map((m) => {
      const own = periods
        .filter((p) => p.bookMetalId === m.id)
        .map(({ id, status, validFrom, validTo }) => ({ id, status, validFrom, validTo }));
      return { ...m, periods: own, activeToday: isActiveOn(own, date) };
    })
    .sort(
      (a, b) =>
        (findElement(a.symbol)?.number ?? 999) - (findElement(b.symbol)?.number ?? 999) ||
        a.symbol.localeCompare(b.symbol)
    );
}

/** One book metal with its periods; null when it is not in this organisation. */
export async function getBookMetalView(
  tenant: Tenant,
  id: string,
  now: Date = new Date()
): Promise<BookMetal | null> {
  return (await listBookMetals(tenant, now)).find((m) => m.id === id) ?? null;
}

async function getBookMetal(tenant: Tenant, id: string): Promise<BookMetalRow | null> {
  return tenant.db.first<BookMetalRow>(
    `SELECT b.id, b.metal_id AS "metalId", m.symbol, m.name,
            b.base_uom AS "baseUom", b.base_currency AS "baseCurrency"
     FROM book_metals b JOIN metals m ON m.id = b.metal_id AND m.organisation_id = b.organisation_id
     WHERE b.organisation_id = $1 AND b.id = $2`,
    [tenant.organisationId, id]
  );
}

async function periodsOf(tenant: Tenant, bookMetalId: string): Promise<Period[]> {
  return tenant.db.query<Period>(
    `SELECT id, status, valid_from AS "validFrom", valid_to AS "validTo"
     FROM book_metal_periods WHERE organisation_id = $1 AND book_metal_id = $2
     ORDER BY valid_from, id`,
    [tenant.organisationId, bookMetalId]
  );
}

/**
 * Activate a metal from the periodic table: creates the metal if the organisation has none yet,
 * its book metal (kg, the organisation's base currency) and an active period from today, open-ended.
 * Returns the book metal id.
 */
export async function activateMetal(
  tenant: Tenant,
  symbol: string,
  now: Date = new Date()
): Promise<string> {
  requireAdmin(tenant);
  const { statements, bookMetalId } = await activationStatements(tenant, symbol, now);
  await tenant.db.batch(statements);
  return bookMetalId;
}

/**
 * Activate several metals at once (the picker's confirm step): all of them are checked first and
 * written in one batch, so either every metal is activated or none is. Returns the book metal ids
 * in the order given. Throws BooksError on `symbols` when none is chosen, or on `symbol` for a
 * non-metal, an unknown element or a metal that is already active.
 */
export async function activateMetals(
  tenant: Tenant,
  symbols: readonly string[],
  now: Date = new Date()
): Promise<string[]> {
  requireAdmin(tenant);
  const unique = [...new Set(symbols)];
  if (unique.length === 0) throw new BooksError('Choose at least one metal', 'symbols');
  const prepared = [];
  for (const symbol of unique) prepared.push(await activationStatements(tenant, symbol, now));
  await tenant.db.batch(prepared.flatMap((p) => p.statements));
  return prepared.map((p) => p.bookMetalId);
}

/** The checks and writes of activating one metal; nothing is written until the caller batches them. */
async function activationStatements(
  tenant: Tenant,
  symbol: string,
  now: Date
): Promise<{ statements: Statement[]; bookMetalId: string }> {
  const element = findElement(symbol);
  if (!element) throw new BooksError('Unknown element', 'symbol');
  if (!element.isMetal) throw new BooksError(`${element.name} is not a metal`, 'symbol');
  const date = todayUtc(now);

  const metal = await tenant.db.first<{ id: string }>(
    'SELECT id FROM metals WHERE organisation_id = $1 AND symbol = $2',
    [tenant.organisationId, element.symbol]
  );
  const existing = metal
    ? await tenant.db.first<{ id: string }>(
        'SELECT id FROM book_metals WHERE organisation_id = $1 AND metal_id = $2',
        [tenant.organisationId, metal.id]
      )
    : null;

  const period = defaultPeriod(date);
  if (existing) {
    const problem = checkPeriod(period, await periodsOf(tenant, existing.id), date);
    if (problem) {
      throw new BooksError(
        `${element.name} already has a period covering today or later; edit its periods instead`,
        'symbol'
      );
    }
  }

  const org = await tenant.db.first<{ baseCurrency: string }>(
    'SELECT base_currency AS "baseCurrency" FROM organisations WHERE id = $1',
    [tenant.organisationId]
  );
  const metalId = metal?.id ?? newId('mtl');
  const bookMetalId = existing?.id ?? newId('bkm');
  const periodId = newId('bkp');
  const statements: Statement[] = [];
  if (!metal) {
    statements.push(
      sql(
        'INSERT INTO metals (id, organisation_id, symbol, name) VALUES ($1, $2, $3, $4)',
        metalId,
        tenant.organisationId,
        element.symbol,
        element.name
      )
    );
  }
  if (!existing) {
    statements.push(
      sql(
        'INSERT INTO book_metals (id, organisation_id, metal_id, base_uom, base_currency) VALUES ($1, $2, $3, $4, $5)',
        bookMetalId,
        tenant.organisationId,
        metalId,
        defaultUom,
        org?.baseCurrency ?? 'USD'
      )
    );
  }
  statements.push(
    sql(
      `INSERT INTO book_metal_periods (id, organisation_id, book_metal_id, status, valid_from, valid_to)
       VALUES ($1, $2, $3, 'active', $4, NULL)`,
      periodId,
      tenant.organisationId,
      bookMetalId,
      date
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'book_metal.activated',
      objectType: 'book_metal',
      objectId: bookMetalId,
      details: { symbol: element.symbol, periodId, validFrom: date },
    })
  );
  return { statements, bookMetalId };
}

/** Change the base UoM and currency of a book metal. False when it is not in this organisation. */
export async function setBaseUnits(
  tenant: Tenant,
  bookMetalId: string,
  input: UnitsInput
): Promise<boolean> {
  requireAdmin(tenant);
  const current = await getBookMetal(tenant, bookMetalId);
  if (!current) return false;
  await tenant.db.batch([
    sql(
      'UPDATE book_metals SET base_uom = $1, base_currency = $2 WHERE organisation_id = $3 AND id = $4',
      input.baseUom,
      input.baseCurrency,
      tenant.organisationId,
      bookMetalId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'book_metal.units_changed',
      objectType: 'book_metal',
      objectId: bookMetalId,
      details: {
        symbol: current.symbol,
        from: { baseUom: current.baseUom, baseCurrency: current.baseCurrency },
        to: input,
      },
    }),
  ]);
  return true;
}

/** Add a period to a book metal. False when the book metal is not in this organisation. */
export async function addPeriod(
  tenant: Tenant,
  bookMetalId: string,
  draft: PeriodDraft,
  now: Date = new Date()
): Promise<boolean> {
  requireAdmin(tenant);
  const metal = await getBookMetal(tenant, bookMetalId);
  if (!metal) return false;
  const problem = checkPeriod(draft, await periodsOf(tenant, bookMetalId), todayUtc(now));
  if (problem) fail(problem);
  const id = newId('bkp');
  await tenant.db.batch([
    sql(
      `INSERT INTO book_metal_periods (id, organisation_id, book_metal_id, status, valid_from, valid_to)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      id,
      tenant.organisationId,
      bookMetalId,
      draft.status,
      draft.validFrom,
      draft.validTo
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'book_metal.period_added',
      objectType: 'book_metal',
      objectId: bookMetalId,
      details: { symbol: metal.symbol, periodId: id, ...draft },
    }),
  ]);
  return true;
}

/** Change a period. False when it is not in this organisation. A past period keeps its status. */
export async function updatePeriod(
  tenant: Tenant,
  periodId: string,
  draft: PeriodDraft,
  now: Date = new Date()
): Promise<boolean> {
  requireAdmin(tenant);
  const row = await tenant.db.first<PeriodRow>(
    `SELECT id, book_metal_id AS "bookMetalId", status, valid_from AS "validFrom", valid_to AS "validTo"
     FROM book_metal_periods WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, periodId]
  );
  if (!row) return false;
  const existing: Period = {
    id: row.id,
    status: row.status,
    validFrom: row.validFrom,
    validTo: row.validTo,
  };
  const others = (await periodsOf(tenant, row.bookMetalId)).filter((p) => p.id !== periodId);
  const problem = checkPeriod(draft, others, todayUtc(now), existing);
  if (problem) fail(problem);
  await tenant.db.batch([
    sql(
      `UPDATE book_metal_periods SET status = $1, valid_from = $2, valid_to = $3
       WHERE organisation_id = $4 AND id = $5`,
      draft.status,
      draft.validFrom,
      draft.validTo,
      tenant.organisationId,
      periodId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'book_metal.period_changed',
      objectType: 'book_metal',
      objectId: row.bookMetalId,
      details: {
        periodId,
        from: { status: existing.status, validFrom: existing.validFrom, validTo: existing.validTo },
        to: draft,
      },
    }),
  ]);
  return true;
}
