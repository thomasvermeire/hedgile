import { useMemo, useState, type KeyboardEvent } from 'react';
import { buildArchitecture, edgePoint, masterName, type Entity } from './layout';
import { migrationFiles } from './migrations';

/** The point `t` (0..1) of the way from `a` to `b`. */
const directionText = { inbound: 'into Hedgile', outbound: 'from Hedgile', both: 'both ways' };

/** Break text into lines of at most `width` characters, at spaces. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && `${line} ${word}`.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

const along = (a: { x: number; y: number }, b: { x: number; y: number }, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

function Legend() {
  return (
    <ul className="arch-legend" aria-label="Legend">
      <li>
        <svg width="34" height="18" aria-hidden="true">
          <rect x="1" y="2" width="32" height="14" rx="3" className="arch-entity--master" />
        </svg>
        Master entity: Hedgile is where it is created and changed
      </li>
      <li>
        <svg width="34" height="18" aria-hidden="true">
          <rect x="1" y="2" width="32" height="14" rx="3" className="arch-entity--slave" />
        </svg>
        Slave entity: another system is master, Hedgile holds the copy
      </li>
      <li>
        <svg width="34" height="18" aria-hidden="true">
          <rect x="1" y="2" width="32" height="14" rx="3" className="arch-source--master" />
        </svg>
        External system that is master for what it provides
      </li>
      <li>
        <svg width="34" height="18" aria-hidden="true">
          <rect x="1" y="2" width="32" height="14" rx="3" className="arch-source--feed" />
        </svg>
        External feed (Hedgile stays master)
      </li>
      <li>
        <svg width="34" height="18" aria-hidden="true">
          <line x1="1" x2="33" y1="9" y2="9" className="arch-link" />
        </svg>
        1:n and 1:1 link (labelled at both ends)
      </li>
      <li>
        <svg width="34" height="18" aria-hidden="true">
          <line x1="1" x2="33" y1="9" y2="9" className="arch-link arch-link--nm" />
        </svg>
        n:m link through an association table
      </li>
    </ul>
  );
}

/**
 * The data architecture: every table of the migrations as an entity in its group, the foreign keys
 * as 1:n and 1:1 links, association tables as n:m links, the external sources next to them, and
 * which system is master for what. It is drawn from the migrations at build time, so a table added
 * by a migration shows up here without editing the page.
 */
export function ArchitecturePage({ files = migrationFiles }: { files?: Record<string, string> }) {
  const architecture = useMemo(() => buildArchitecture(files), [files]);
  const [showTenancy, setShowTenancy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const byName = new Map(architecture.entities.map((e) => [e.table.name, e]));
  const links = architecture.links.filter(
    (l) => (showTenancy || !l.hidden) && byName.has(l.child) && byName.has(l.parent)
  );
  const groupLabel = new Map(architecture.groups.map((g) => [g.group.id, g.group.label]));
  const chosen = selected ? byName.get(selected) : undefined;
  // one line per pair of entities, with every association table that links them
  const nmPairs = architecture.manyToMany.reduce<{ a: string; b: string; via: string[] }[]>(
    (pairs, m) => {
      const pair = pairs.find((p) => p.a === m.a && p.b === m.b);
      if (pair) pair.via.push(m.via);
      else pairs.push({ a: m.a, b: m.b, via: [m.via] });
      return pairs;
    },
    []
  );

  function onKey(event: KeyboardEvent<SVGGElement>, name: string) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelected(name);
    }
  }

  const masters = architecture.entities.filter((e) => e.role === 'master').length;
  const slaves = architecture.entities.length - masters;

  return (
    <div className="arch">
      <p className="muted">
        {architecture.entities.length} entities ({masters} mastered in Hedgile, {slaves} mastered
        elsewhere), drawn from the database migrations. Select an entity to see its columns and
        links.
      </p>
      <Legend />
      <label className="arch__toggle">
        <input
          type="checkbox"
          checked={showTenancy}
          onChange={(e) => setShowTenancy(e.target.checked)}
        />{' '}
        Show the links to the organisation and the author that every table has
      </label>
      <svg
        className="arch__svg"
        viewBox={`0 0 ${architecture.width} ${architecture.height}`}
        role="group"
        aria-label="Data architecture diagram"
      >
        {architecture.groups.map((g) => (
          <g key={g.group.id} data-testid={`group-${g.group.id}`}>
            <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={10} className="arch-group" />
            <text x={g.x + 12} y={g.y + 19} className="arch-group__label">
              {g.group.label}
            </text>
            <text x={g.x + g.w - 12} y={g.y + 19} textAnchor="end" className="arch-group__master">
              master: {masterName(g.group.master)}
            </text>
          </g>
        ))}

        {links.map((l) => {
          const child = byName.get(l.child) as Entity;
          const parent = byName.get(l.parent) as Entity;
          const a = edgePoint(child, parent);
          const b = edgePoint(parent, child);
          const active = selected === l.child || selected === l.parent;
          const nearChild = along(a, b, 0.1);
          const nearParent = along(b, a, 0.1);
          return (
            <g
              key={`${l.child}.${l.column}`}
              data-testid={`link-${l.child}-${l.parent}`}
              data-cardinality={l.cardinality}
              className={`arch-link-group${active ? ' arch-link-group--active' : ''}`}
            >
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="arch-link">
                <title>{`${l.parent} ${l.cardinality} ${l.child} (${l.column})`}</title>
              </line>
              <text x={nearParent.x} y={nearParent.y - 2} className="arch-card">
                1
              </text>
              <text x={nearChild.x} y={nearChild.y - 2} className="arch-card">
                {l.cardinality === '1:1' ? '1' : 'n'}
              </text>
            </g>
          );
        })}

        {nmPairs.map((m) => {
          const a = byName.get(m.a);
          const b = byName.get(m.b);
          if (!a || !b) return null;
          const from = edgePoint(a, b);
          const to = edgePoint(b, a);
          const mid = along(from, to, 0.5);
          return (
            <g key={`${m.a}-${m.b}`} data-testid={`nm-${m.a}-${m.b}`} data-cardinality="n:m">
              <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} className="arch-link arch-link--nm">
                <title>{`${m.a} n:m ${m.b} through ${m.via.join(' and ')}`}</title>
              </line>
              <text x={mid.x} y={mid.y - 3} textAnchor="middle" className="arch-card arch-card--nm">
                n:m
              </text>
            </g>
          );
        })}

        {architecture.sources.map((s) => {
          const master = s.source.master !== null;
          return (
            <g
              key={s.source.id}
              data-testid={`source-${s.source.id}`}
              data-role={master ? 'master' : 'feed'}
              className={`arch-source ${master ? 'arch-source--master' : 'arch-source--feed'}`}
            >
              <rect x={s.x} y={s.y} width={s.w} height={s.h} rx={10} />
              <text x={s.x + 10} y={s.y + 20} className="arch-source__name">
                {s.source.name}
              </text>
              <text x={s.x + 10} y={s.y + 36} className="arch-source__note">
                {master ? 'master system' : 'feed'}
                {s.source.live ? ' · live' : ' · planned'} · {directionText[s.source.direction]}
              </text>
              {wrap(
                `feeds ${s.source.feeds.map((id) => groupLabel.get(id) ?? id).join(', ')}`,
                36
              ).map((line, i) => (
                <text key={line} x={s.x + 10} y={s.y + 52 + i * 12} className="arch-source__note">
                  {line}
                </text>
              ))}
              <title>{s.source.description}</title>
            </g>
          );
        })}

        {architecture.entities.map((e) => {
          const name = e.table.name;
          const isSelected = selected === name;
          return (
            <g
              key={name}
              data-testid={`entity-${name}`}
              data-role={e.role}
              className={`arch-entity arch-entity--${e.role}${isSelected ? ' arch-entity--selected' : ''}${e.classified ? '' : ' arch-entity--unclassified'}`}
              role="button"
              tabIndex={0}
              aria-pressed={isSelected}
              aria-label={`${name}, ${e.role === 'master' ? 'master' : `slave of ${masterName(e.master)}`}`}
              onClick={() => setSelected(name)}
              onKeyDown={(event) => onKey(event, name)}
            >
              <rect x={e.x} y={e.y} width={e.w} height={e.h} rx={5} />
              <text x={e.x + 8} y={e.y + e.h / 2 + 4} className="arch-entity__name">
                {name}
              </text>
              <text
                x={e.x + e.w - 8}
                y={e.y + e.h / 2 + 4}
                textAnchor="end"
                className="arch-entity__role"
              >
                {e.role === 'master' ? 'M' : 'S'}
              </text>
            </g>
          );
        })}
      </svg>

      {chosen ? <EntityDetails entity={chosen} architecture={architecture} /> : null}
    </div>
  );
}

function EntityDetails({
  entity,
  architecture,
}: {
  entity: Entity;
  architecture: ReturnType<typeof buildArchitecture>;
}) {
  const name = entity.table.name;
  const out = architecture.links.filter((l) => l.child === name);
  const incoming = architecture.links.filter((l) => l.parent === name);
  const nm = architecture.manyToMany.filter((m) => m.a === name || m.b === name);
  return (
    <section className="arch__details" aria-label={`Details of ${name}`}>
      <h2>{name}</h2>
      <p>
        {entity.group.label}.{' '}
        {entity.role === 'master'
          ? 'Hedgile is master of this entity.'
          : `${masterName(entity.master)} is master; Hedgile holds the copy (slave).`}
      </p>
      <h3>Links</h3>
      <ul>
        {out.map((l) => (
          <li key={`o-${l.column}`}>
            {l.parent} {l.cardinality} {name} ({l.column}
            {l.optional ? ', optional' : ''})
          </li>
        ))}
        {incoming.map((l) => (
          <li key={`i-${l.child}-${l.column}`}>
            {name} {l.cardinality} {l.child} ({l.column})
          </li>
        ))}
        {nm.map((m) => (
          <li key={`m-${m.a}-${m.b}-${m.via}`}>
            {m.a} n:m {m.b} through {m.via}
          </li>
        ))}
      </ul>
      <h3>Columns</h3>
      <table className="process-table">
        <tbody>
          {entity.table.columns.map((c) => (
            <tr key={c.name}>
              <td>{c.name}</td>
              <td>{c.type}</td>
              <td>{c.references ? `→ ${c.references.table}` : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
