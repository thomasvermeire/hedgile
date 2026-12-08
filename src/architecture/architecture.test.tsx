// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ArchitecturePage } from './ArchitecturePage';
import { migrationFiles } from './migrations';
import { parseMigrations } from './parse';
import { classificationProblems, externalSources } from './systems';

afterEach(cleanup);

/** The migrations as `pnpm db:migrate` reads them, straight from disk. */
function diskMigrations(): Record<string, string> {
  const dir = join(process.cwd(), 'migrations');
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .map((f) => [`migrations/${f}`, readFileSync(join(dir, f), 'utf8')])
  );
}

/** Table names found with a plain regex, independent of the parser the page uses. */
function tablesInSql(files: Record<string, string>): string[] {
  const names = new Set<string>();
  for (const sql of Object.values(files)) {
    for (const m of sql.matchAll(/^\s*CREATE\s+TABLE\s+([a-z_][a-z0-9_]*)/gim)) {
      names.add((m[1] as string).toLowerCase());
    }
  }
  return [...names];
}

describe('data architecture page', () => {
  it('AC1: shows every entity with its link type (1:n, 1:1, n:m)', () => {
    render(<ArchitecturePage />);
    expect(screen.getByTestId('entity-contracts')).toBeInTheDocument();
    expect(screen.getByTestId('entity-contract_items')).toBeInTheDocument();
    // a contract has many items: 1:n
    expect(screen.getByTestId('link-contract_items-contracts')).toHaveAttribute(
      'data-cardinality',
      '1:n'
    );
    // a provisional invoice is settled by at most one final invoice: 1:1
    expect(screen.getByTestId('link-invoices-invoices')).toHaveAttribute('data-cardinality', '1:1');
    // an item is priced on many references and a reference prices many items: n:m
    expect(screen.getByTestId('nm-contract_items-metal_references')).toHaveAttribute(
      'data-cardinality',
      'n:m'
    );
    // declared where the foreign keys alone do not show it: contracts and materials through their items
    expect(screen.getByTestId('nm-contracts-materials')).toHaveAttribute('data-cardinality', 'n:m');
  });

  it('AC1: shows the external sources (ERP and the market feeds) feeding the entities', () => {
    render(<ArchitecturePage />);
    expect(screen.getByTestId('source-erp')).toHaveTextContent('ERP');
    expect(screen.getByTestId('source-market-feeds')).toHaveTextContent('Market feeds');
    expect(externalSources.map((s) => s.id)).toEqual(
      expect.arrayContaining(['erp', 'market-feeds', 'inspectors', 'laimonid', 'laimon'])
    );
  });

  it('AC1: links to the organisation and the author are hidden until asked for', () => {
    render(<ArchitecturePage />);
    expect(screen.queryByTestId('link-contracts-organisations')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Show the links to the organisation/));
    expect(screen.getByTestId('link-contracts-organisations')).toHaveAttribute(
      'data-cardinality',
      '1:n'
    );
  });

  it('AC1: selecting an entity lists its links and columns', () => {
    render(<ArchitecturePage />);
    fireEvent.click(screen.getByTestId('entity-contracts'));
    const details = screen.getByRole('region', { name: 'Details of contracts' });
    expect(within(details).getByText(/contracts 1:n contract_items \(contract_id\)/)).toBeVisible();
    expect(within(details).getByText('spot_exchange_rate')).toBeVisible();
  });

  it('AC2: master and slave entities look different and say so', () => {
    render(<ArchitecturePage />);
    const master = screen.getByTestId('entity-prices');
    const slave = screen.getByTestId('entity-business_partners');
    expect(master).toHaveAttribute('data-role', 'master');
    expect(slave).toHaveAttribute('data-role', 'slave');
    expect(master.getAttribute('class')).toContain('arch-entity--master');
    expect(slave.getAttribute('class')).toContain('arch-entity--slave');
    expect(master.getAttribute('class')).not.toBe(slave.getAttribute('class'));
    expect(master).toHaveAccessibleName('prices, master');
    expect(slave).toHaveAccessibleName('business_partners, slave of ERP');
    expect(within(master).getByText('M')).toBeInTheDocument();
    expect(within(slave).getByText('S')).toBeInTheDocument();
  });

  it('AC2: an external system that is master looks different from a feed', () => {
    render(<ArchitecturePage />);
    const erp = screen.getByTestId('source-erp');
    const feed = screen.getByTestId('source-market-feeds');
    expect(erp).toHaveAttribute('data-role', 'master');
    expect(feed).toHaveAttribute('data-role', 'feed');
    expect(erp.getAttribute('class')).not.toBe(feed.getAttribute('class'));
    expect(screen.getByRole('list', { name: 'Legend' })).toHaveTextContent('Slave entity');
    expect(screen.getByTestId('group-master-data')).toHaveTextContent('master: ERP');
    expect(screen.getByTestId('group-market-data')).toHaveTextContent('master: Hedgile');
  });

  it('AC3: every table of the migrations on disk is drawn (a new table appears without editing the page)', () => {
    const files = diskMigrations();
    expect(Object.keys(migrationFiles)).toEqual(Object.keys(files));
    render(<ArchitecturePage />);
    const tables = tablesInSql(files);
    expect(tables.length).toBeGreaterThan(40);
    for (const name of tables) {
      expect(screen.getByTestId(`entity-${name}`), `table ${name} is missing`).toBeInTheDocument();
    }
    expect(screen.getAllByTestId(/^entity-/)).toHaveLength(tables.length);
  });

  it('AC3: a table added by a new migration is drawn at once, and flagged until it is classified', () => {
    const files = {
      ...diskMigrations(),
      'migrations/9999_new.sql': `CREATE TABLE gadgets (
        id TEXT PRIMARY KEY,
        contract_id TEXT NOT NULL REFERENCES contracts (id)
      );`,
    };
    render(<ArchitecturePage files={files} />);
    const gadgets = screen.getByTestId('entity-gadgets');
    expect(gadgets.getAttribute('class')).toContain('arch-entity--unclassified');
    expect(screen.getByTestId('group-unclassified')).toHaveTextContent('Not classified yet');
    expect(screen.getByTestId('link-gadgets-contracts')).toHaveAttribute('data-cardinality', '1:n');
    const problems = classificationProblems(parseMigrations(files).tables.map((t) => t.name));
    expect(problems.unclassified).toEqual(['gadgets']);
  });

  it('AC3: every table of the model is classified (a group and a master system), and nothing classified is gone', () => {
    const tables = parseMigrations(diskMigrations()).tables.map((t) => t.name);
    expect(classificationProblems(tables)).toEqual({ unclassified: [], unknown: [] });
  });
});
