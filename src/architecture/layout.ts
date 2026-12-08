/**
 * The model of the architecture page: the tables of the migrations arranged in their groups, the
 * links between them and the external sources, with a hand-drawn grid layout (no layout library).
 * Pure, so a test can check it without a browser.
 */
import {
  parseMigrations,
  TENANCY,
  type DataModel,
  type Link,
  type ManyToMany,
  type TableDef,
} from './parse';
import {
  declaredManyToMany,
  entityInfo,
  externalSources,
  groups,
  systems,
  type EntityGroup,
  type ExternalSource,
  type SystemId,
} from './systems';

export const UNCLASSIFIED: EntityGroup = {
  id: 'unclassified',
  label: 'Not classified yet',
  master: 'hedgile',
  tables: [],
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Entity extends Box {
  table: TableDef;
  group: EntityGroup;
  master: SystemId;
  role: 'master' | 'slave';
  /** False for a table nobody classified: it is still drawn, in the unclassified group. */
  classified: boolean;
}

export interface GroupBox extends Box {
  group: EntityGroup;
}

export interface SourceBox extends Box {
  source: ExternalSource;
}

export interface Architecture {
  width: number;
  height: number;
  groups: GroupBox[];
  entities: Entity[];
  sources: SourceBox[];
  /** Every link of the model; `hidden` for the ones drawn only on request. */
  links: (Link & { hidden: boolean })[];
  manyToMany: ManyToMany[];
}

const ENTITY_W = 176;
const ENTITY_H = 30;
const GAP = 10;
const GROUP_HEAD = 28;
const GROUP_COLUMNS = 3;
const ENTITY_COLUMNS = 2;
const SOURCES_W = 210;
const SOURCE_H = 96;
const MARGIN = 16;

const groupWidth = ENTITY_COLUMNS * ENTITY_W + (ENTITY_COLUMNS + 1) * GAP;

/** Links to the tenant and author tables are on every table: drawn only on request. */
const isTenancyLink = (l: Link) => TENANCY.includes(l.parent);

/** Build the architecture from the SQL migrations (`{ 'migrations/0001_init.sql': text, ... }`). */
export function buildArchitecture(files: Record<string, string>): Architecture {
  return arrange(parseMigrations(files));
}

export function arrange(model: DataModel): Architecture {
  const info = entityInfo();
  const byGroup = new Map<string, TableDef[]>();
  const unclassified: TableDef[] = [];
  for (const table of model.tables) {
    const known = info.get(table.name);
    if (!known) unclassified.push(table);
    else byGroup.set(known.group.id, [...(byGroup.get(known.group.id) ?? []), table]);
  }
  const drawn: { group: EntityGroup; tables: TableDef[] }[] = groups
    .map((group) => ({
      group,
      // in the order the group lists them, so related tables sit together
      tables: group.tables
        .map((name) => (byGroup.get(group.id) ?? []).find((t) => t.name === name))
        .filter((t): t is TableDef => t !== undefined),
    }))
    .filter((g) => g.tables.length > 0);
  if (unclassified.length > 0) drawn.push({ group: UNCLASSIFIED, tables: unclassified });

  const left = MARGIN + SOURCES_W + 40;
  const groupBoxes: GroupBox[] = [];
  const entities: Entity[] = [];
  let rowTop = MARGIN;
  for (let start = 0; start < drawn.length; start += GROUP_COLUMNS) {
    const row = drawn.slice(start, start + GROUP_COLUMNS);
    const heights = row.map(
      ({ tables }) =>
        GROUP_HEAD + Math.ceil(tables.length / ENTITY_COLUMNS) * (ENTITY_H + GAP) + GAP
    );
    const rowHeight = Math.max(...heights);
    row.forEach(({ group, tables }, column) => {
      const x = left + column * (groupWidth + 28);
      groupBoxes.push({ group, x, y: rowTop, w: groupWidth, h: rowHeight });
      tables.forEach((table, n) => {
        const known = info.get(table.name);
        entities.push({
          table,
          group,
          master: known?.master ?? 'hedgile',
          role: known?.role ?? 'master',
          classified: known !== undefined,
          x: x + GAP + (n % ENTITY_COLUMNS) * (ENTITY_W + GAP),
          y: rowTop + GROUP_HEAD + Math.floor(n / ENTITY_COLUMNS) * (ENTITY_H + GAP),
          w: ENTITY_W,
          h: ENTITY_H,
        });
      });
    });
    rowTop += rowHeight + 28;
  }

  // the sources stand in a column on the left, each at the height of the groups it feeds
  const sources: SourceBox[] = [];
  let nextFree = MARGIN;
  for (const source of externalSources) {
    const fed = groupBoxes.filter((g) => source.feeds.includes(g.group.id));
    const wanted = fed.length > 0 ? Math.min(...fed.map((g) => g.y)) : nextFree;
    const y = Math.max(wanted, nextFree);
    sources.push({ source, x: MARGIN, y, w: SOURCES_W, h: SOURCE_H });
    nextFree = y + SOURCE_H + 18;
  }

  const width = left + GROUP_COLUMNS * (groupWidth + 28) - 28 + MARGIN;
  const height = Math.max(rowTop - 28 + MARGIN, nextFree);

  const tableNames = new Set(model.tables.map((t) => t.name));
  const manyToMany = [...model.manyToMany];
  for (const declared of declaredManyToMany) {
    const exists = manyToMany.some(
      (m) =>
        m.via === declared.via &&
        [m.a, m.b].sort().join() === [declared.a, declared.b].sort().join()
    );
    if (!exists && tableNames.has(declared.via)) manyToMany.push(declared);
  }
  return {
    width,
    height,
    groups: groupBoxes,
    entities,
    sources,
    links: model.links.map((l) => ({ ...l, hidden: isTenancyLink(l) })),
    manyToMany: manyToMany.filter((m) => tableNames.has(m.a) && tableNames.has(m.b)),
  };
}

export const masterName = (id: SystemId): string => systems[id].name;

/** Where a line from the centre of `from` to the centre of `to` crosses the border of `from`. */
export function edgePoint(from: Box, to: Box): { x: number; y: number } {
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  const dx = to.x + to.w / 2 - cx;
  const dy = to.y + to.h / 2 - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scale = Math.min(
    dx === 0 ? Infinity : from.w / 2 / Math.abs(dx),
    dy === 0 ? Infinity : from.h / 2 / Math.abs(dy)
  );
  return { x: cx + dx * scale, y: cy + dy * scale };
}
