/**
 * The data model, read from the SQL migrations (pure: no file access, so the browser bundle and
 * the tests use the same code). Tables come from CREATE TABLE and ALTER TABLE ... ADD COLUMN,
 * relations from REFERENCES and FOREIGN KEY, uniqueness from UNIQUE, PRIMARY KEY and
 * CREATE UNIQUE INDEX. Migrations are applied in file-name order, as `pnpm db:migrate` does.
 *
 * Link types:
 *   1:n  a foreign key column that is not unique (one parent row, many child rows)
 *   1:1  a foreign key column that is unique on its own (or is the primary key)
 *   n:m  an association table: two foreign keys of different parents inside one UNIQUE constraint
 *        (e.g. UNIQUE (item_id, metal_reference_id)); the two parents are n:m through that table
 */

export interface ColumnDef {
  name: string;
  type: string;
  notNull: boolean;
  references: { table: string; column: string } | null;
}

export interface TableDef {
  name: string;
  columns: ColumnDef[];
  /** Every UNIQUE / PRIMARY KEY column set (single columns included). */
  uniques: string[][];
  /** The migration file that created it. */
  file: string;
}

export type Cardinality = '1:1' | '1:n';

export interface Link {
  /** The table that holds the foreign key. */
  child: string;
  column: string;
  parent: string;
  parentColumn: string;
  cardinality: Cardinality;
  /** The foreign key may be empty (the child can exist without a parent). */
  optional: boolean;
}

export interface ManyToMany {
  a: string;
  b: string;
  /** The association table that holds both foreign keys. */
  via: string;
}

export interface DataModel {
  tables: TableDef[];
  links: Link[];
  manyToMany: ManyToMany[];
}

const IDENT = '[a-z_][a-z0-9_]*';

/** Tables every organisation-owned table points to. */
export const TENANCY = ['organisations', 'users'];

function stripComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '');
}

/** Split on commas that are not inside parentheses. */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of body) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** The text between the parenthesis opened at `open` and its match. */
function balanced(text: string, open: number): { body: string; end: number } | null {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      depth--;
      if (depth === 0) return { body: text.slice(open + 1, i), end: i };
    }
  }
  return null;
}

const columnList = (text: string): string[] =>
  text
    .split(',')
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);

const CONSTRAINT_START = /^(constraint|primary\s+key|unique|foreign\s+key|check|exclude)\b/i;

function parseColumn(
  part: string
): { column: ColumnDef; unique: boolean; primary: boolean } | null {
  const m = new RegExp(`^(${IDENT})\\s+([a-z_][a-z0-9_]*(?:\\s*\\([^)]*\\))?)`, 'i').exec(part);
  if (!m) return null;
  const refs = new RegExp(`\\breferences\\s+(${IDENT})\\s*\\(\\s*(${IDENT})\\s*\\)`, 'i').exec(
    part
  );
  const rest = part.slice(m[0].length);
  const primary = /\bprimary\s+key\b/i.test(rest);
  return {
    column: {
      name: (m[1] as string).toLowerCase(),
      type: (m[2] as string).replace(/\s+/g, '').toUpperCase(),
      notNull: primary || /\bnot\s+null\b/i.test(rest),
      references: refs
        ? { table: (refs[1] as string).toLowerCase(), column: (refs[2] as string).toLowerCase() }
        : null,
    },
    unique: /\bunique\b/i.test(rest),
    primary,
  };
}

/** A table-level constraint (UNIQUE, PRIMARY KEY, FOREIGN KEY), possibly named. */
function applyConstraint(table: TableDef, part: string): void {
  const text = part.replace(new RegExp(`^constraint\\s+${IDENT}\\s+`, 'i'), '');
  const unique = /^(?:unique|primary\s+key)\s*\(([^)]*)\)/i.exec(text);
  if (unique) {
    table.uniques.push(columnList(unique[1] as string));
    return;
  }
  const fk = new RegExp(
    `^foreign\\s+key\\s*\\(\\s*(${IDENT})\\s*\\)\\s*references\\s+(${IDENT})\\s*\\(\\s*(${IDENT})\\s*\\)`,
    'i'
  ).exec(text);
  if (fk) {
    const column = table.columns.find((c) => c.name === (fk[1] as string).toLowerCase());
    if (column) {
      column.references = {
        table: (fk[2] as string).toLowerCase(),
        column: (fk[3] as string).toLowerCase(),
      };
    }
  }
}

function addColumn(table: TableDef, part: string): void {
  const parsed = parseColumn(part);
  if (!parsed) return;
  const existing = table.columns.findIndex((c) => c.name === parsed.column.name);
  if (existing >= 0) table.columns.splice(existing, 1);
  table.columns.push(parsed.column);
  if (parsed.unique || parsed.primary) table.uniques.push([parsed.column.name]);
}

/** Read the tables and relations of migrations given as `{ 'migrations/0001_init.sql': text }`. */
export function parseMigrations(files: Record<string, string>): DataModel {
  const tables = new Map<string, TableDef>();
  const names = Object.keys(files).sort((a, b) => a.localeCompare(b));
  for (const file of names) {
    const sql = stripComments(files[file] as string);
    // statements in file order: CREATE TABLE, ALTER TABLE, CREATE UNIQUE INDEX, DROP TABLE
    const statement = new RegExp(
      `create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(${IDENT})\\s*\\(` +
        `|alter\\s+table\\s+(?:only\\s+)?(${IDENT})\\s+([^;]*);` +
        `|create\\s+unique\\s+index\\s+(?:if\\s+not\\s+exists\\s+)?${IDENT}\\s+on\\s+(${IDENT})\\s*\\(([^)]*)\\)` +
        `|drop\\s+table\\s+(?:if\\s+exists\\s+)?([^;]*);`,
      'gi'
    );
    let m: RegExpExecArray | null;
    while ((m = statement.exec(sql))) {
      if (m[1]) {
        const open = m.index + m[0].length - 1;
        const group = balanced(sql, open);
        if (!group) continue;
        const table: TableDef = { name: m[1].toLowerCase(), columns: [], uniques: [], file };
        for (const part of splitTopLevel(group.body)) {
          if (CONSTRAINT_START.test(part)) continue;
          addColumn(table, part);
        }
        for (const part of splitTopLevel(group.body)) {
          if (CONSTRAINT_START.test(part)) applyConstraint(table, part);
        }
        tables.set(table.name, table);
        statement.lastIndex = group.end + 1;
      } else if (m[2]) {
        const table = tables.get(m[2].toLowerCase());
        if (!table) continue;
        for (const part of splitTopLevel(m[3] as string)) {
          const add = /^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?([\s\S]*)$/i.exec(part);
          const drop = new RegExp(`^drop\\s+column\\s+(?:if\\s+exists\\s+)?(${IDENT})`, 'i').exec(
            part
          );
          if (drop) {
            const name = (drop[1] as string).toLowerCase();
            table.columns = table.columns.filter((c) => c.name !== name);
          } else if (add) {
            const body = add[1] as string;
            if (CONSTRAINT_START.test(body)) applyConstraint(table, body);
            else addColumn(table, body);
          }
        }
      } else if (m[4]) {
        const table = tables.get(m[4].toLowerCase());
        const cols = columnList(m[5] as string);
        if (table && cols.every((c) => new RegExp(`^${IDENT}$`).test(c))) table.uniques.push(cols);
      } else if (m[6]) {
        for (const name of columnList(m[6])) tables.delete(name);
      }
    }
  }

  const list = [...tables.values()];
  const links: Link[] = [];
  const manyToMany: ManyToMany[] = [];
  for (const table of list) {
    const single = new Set(table.uniques.filter((u) => u.length === 1).map((u) => u[0]));
    for (const column of table.columns) {
      if (!column.references || !tables.has(column.references.table)) continue;
      links.push({
        child: table.name,
        column: column.name,
        parent: column.references.table,
        parentColumn: column.references.column,
        cardinality: single.has(column.name) ? '1:1' : '1:n',
        optional: !column.notNull,
      });
    }
    const parentOf = new Map(
      table.columns.filter((c) => c.references).map((c) => [c.name, c.references?.table as string])
    );
    for (const unique of table.uniques) {
      // the tenant and the author are on every table: they say nothing about the business model
      const parents = [
        ...new Set(unique.map((c) => parentOf.get(c)).filter((p) => p && !TENANCY.includes(p))),
      ] as string[];
      if (parents.length < 2) continue;
      for (let i = 0; i < parents.length; i++) {
        for (let j = i + 1; j < parents.length; j++) {
          const [a, b] = [parents[i] as string, parents[j] as string].sort();
          if (!manyToMany.some((x) => x.a === a && x.b === b && x.via === table.name)) {
            manyToMany.push({ a: a as string, b: b as string, via: table.name });
          }
        }
      }
    }
  }
  return { tables: list, links, manyToMany };
}
