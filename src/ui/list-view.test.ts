import { describe, expect, it } from 'vitest';
import {
  emptyFilters,
  filterListRows,
  listFiltersActive,
  newestFirst,
  optionsFrom,
  pageSizeKey,
  readPageSize,
  showingText,
  sliceRows,
  visibleCount,
  writePageSize,
  type ListRules,
} from './list-view';

interface Row {
  id: string;
  date: string;
  stamp: string;
  contract: string;
  text: string;
}
const rules: ListRules<Row> = {
  searchText: (r) => [r.id, r.text],
  selects: { contract: (r) => r.contract },
  dateOf: (r) => r.date,
  stampOf: (r) => r.stamp,
};
const rows: Row[] = [
  { id: 'a', date: '2026-01-05', stamp: '1', contract: 'K1', text: 'Nickel' },
  { id: 'b', date: '2026-03-01', stamp: '1', contract: 'K2', text: 'Cobalt' },
  { id: 'c', date: '2026-03-01', stamp: '2', contract: 'K1', text: 'Nickel sulphate' },
];

describe('list view rules', () => {
  it('AC3: sorts newest first by date, then by when the row was written', () => {
    expect(newestFirst(rows, rules.dateOf, rules.stampOf).map((r) => r.id)).toEqual([
      'c',
      'b',
      'a',
    ]);
  });

  it('AC3: starts with 10 rows and takes the remembered choice, one key per list', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(readPageSize(storage, 'deliveries-purchase')).toBe(10);
    writePageSize(storage, 'deliveries-purchase', 25);
    writePageSize(storage, 'call-offs-purchase', 'all');
    expect(readPageSize(storage, 'deliveries-purchase')).toBe(25);
    expect(readPageSize(storage, 'call-offs-purchase')).toBe('all');
    expect(pageSizeKey('a')).not.toBe(pageSizeKey('b'));
    store.set(pageSizeKey('x'), '7');
    expect(readPageSize(storage, 'x')).toBe(10);
    expect(readPageSize(null, 'x')).toBe(10);
  });

  it('AC3: "Show N more" adds the chosen size again; All shows everything', () => {
    const many = Array.from({ length: 46 }, (_, i) => i);
    expect(sliceRows(many, visibleCount(10, 0))).toHaveLength(10);
    expect(sliceRows(many, visibleCount(10, 1))).toHaveLength(20);
    expect(sliceRows(many, visibleCount(25, 1))).toHaveLength(46);
    expect(sliceRows(many, visibleCount('all', 3))).toHaveLength(46);
  });

  it('AC2: search looks in the given words, selects and the date range are inclusive', () => {
    const f = emptyFilters(['contract']);
    expect(listFiltersActive(f)).toBe(false);
    expect(filterListRows(rows, { ...f, search: ' SULPHATE ' }, rules).map((r) => r.id)).toEqual([
      'c',
    ]);
    expect(
      filterListRows(rows, { ...f, select: { contract: 'K1' } }, rules).map((r) => r.id)
    ).toEqual(['a', 'c']);
    expect(
      filterListRows(rows, { ...f, from: '2026-03-01', to: '2026-03-01' }, rules).map((r) => r.id)
    ).toEqual(['b', 'c']);
    expect(listFiltersActive({ ...f, from: '2026-03-01' })).toBe(true);
  });

  it('AC2: filter options are the distinct values of the rows', () => {
    expect(optionsFrom(rows, (r) => ({ value: r.contract, label: r.contract }))).toEqual([
      { value: 'K1', label: 'K1' },
      { value: 'K2', label: 'K2' },
    ]);
  });

  it('AC2: a row may have several values for one filter (a contract with two materials)', () => {
    const multi: ListRules<Row> = { ...rules, selects: { contract: (r) => r.contract.split(',') } };
    const many = [{ ...rows[0]!, contract: 'K1,K2' }, rows[1]!];
    const f = { ...emptyFilters(['contract']), select: { contract: 'K1' } };
    expect(filterListRows(many, f, multi).map((r) => r.id)).toEqual(['a']);
    expect(
      optionsFrom(many, (r) => r.contract.split(',').map((v) => ({ value: v, label: v })))
    ).toEqual([
      { value: 'K1', label: 'K1' },
      { value: 'K2', label: 'K2' },
    ]);
  });

  it('AC3: says how many of how many are shown', () => {
    const noun = { singular: 'delivery', plural: 'deliveries' };
    expect(showingText({ shown: 10, total: 46, filtered: false, noun })).toBe(
      'Showing the 10 most recent of 46'
    );
    expect(showingText({ shown: 46, total: 46, filtered: false, noun })).toBe(
      'Showing all 46 deliveries'
    );
    expect(showingText({ shown: 3, total: 3, filtered: true, noun })).toBe('Showing all 3 matches');
    expect(showingText({ shown: 10, total: 12, filtered: true, noun })).toBe(
      'Showing the 10 most recent of 12 matches'
    );
  });

  it('AC1: a row can have several values for one filter (payable metals), and the options list each once', () => {
    interface M {
      name: string;
      metals: string[];
    }
    const rows: M[] = [
      { name: 'Hydroxide', metals: ['Ni', 'Co'] },
      { name: 'Matte', metals: ['Ni'] },
      { name: 'Scrap', metals: [] },
    ];
    const multi = {
      searchText: (r: M) => [r.name],
      selects: { payable: (r: M) => r.metals },
      dateOf: () => '',
    };
    const f = { ...emptyFilters(['payable']), select: { payable: 'Co' } };
    expect(filterListRows(rows, f, multi).map((r) => r.name)).toEqual(['Hydroxide']);
    expect(
      optionsFrom(rows, (r) => r.metals.map((m) => ({ value: m, label: m }))).map((o) => o.value)
    ).toEqual(['Co', 'Ni']);
  });
});
