import { describe, expect, it } from 'vitest';
import { settingsPath, settingsSections } from '../settings/sections';
import { buildMenu, findByPath, type MenuItem } from './menu';

const labels = (items: MenuItem[] | undefined) => (items ?? []).map((i) => i.label);
const child = (items: MenuItem[] | undefined, label: string) =>
  items?.find((i) => i.label === label);

describe('buildMenu', () => {
  const menu = buildMenu([{ id: 'ref_lme_ni_cash', name: 'LME Nickel Cash' }]);

  it('has the top level in the spec order', () => {
    expect(labels(menu)).toEqual(['Market Data', 'Process', 'Master Data', 'Settings', 'Claude']);
  });

  it('lists one Metals entry per active reference, and Currencies locked', () => {
    const marketData = child(menu, 'Market Data');
    expect(labels(marketData?.children)).toEqual(['Metals', 'Currencies']);
    expect(labels(child(marketData?.children, 'Metals')?.children)).toEqual(['LME Nickel Cash']);
    expect(child(marketData?.children, 'Currencies')?.locked).toBe(true);
  });

  it('AC1: opens Process with Documents, the page where a PDF is handed to Claude', () => {
    const first = child(menu, 'Process')?.children?.[0];
    expect(first).toMatchObject({
      label: 'Documents',
      path: '/laimon/documents/new',
      icon: 'documents',
    });
    expect(first?.locked).toBeUndefined();
    expect(findByPath(menu, '/laimon/documents/new')?.item.label).toBe('Documents');
  });

  it('has every Process entry in order, with the locks from the spec', () => {
    const process = child(menu, 'Process')?.children;
    expect(labels(process)).toEqual(['Documents', 'Purchasing', 'Sales', 'Quality', 'Hedging']);
    const shape = (label: string) =>
      child(process, label)?.children?.map((i) => `${i.label}${i.locked ? ' (locked)' : ''}`);
    expect(shape('Purchasing')).toEqual([
      'Quotes (locked)',
      'Contracts',
      'Call-offs',
      'Deliveries',
      'Inbound Delivery',
      'Lots',
      'Invoices',
    ]);
    expect(shape('Sales')).toEqual([
      'Quotes (locked)',
      'Contracts',
      'Call-offs',
      'Deliveries',
      'Outbound Delivery (locked)',
      'Lots',
      'Invoices (locked)',
    ]);
    expect(shape('Quality')).toEqual(['Inspection lots', 'Analysis', 'Certificates of Analysis']);
    expect(shape('Hedging')).toEqual([
      'Hedging Lines',
      'Paper Transactions (locked)',
      'Valuation Run',
      'Reporting',
      'Strategic Inventory',
    ]);
  });

  it('AC1: Purchasing > Invoices opens /process/purchasing/invoices; Sales > Invoices stays locked', () => {
    const process = child(menu, 'Process')?.children;
    const purchasing = child(child(process, 'Purchasing')?.children, 'Invoices');
    expect(purchasing?.locked).toBeUndefined();
    expect(purchasing?.path).toBe('/process/purchasing/invoices');
    expect(findByPath(menu, '/process/purchasing/invoices')?.item.label).toBe('Invoices');
    const sales = child(child(process, 'Sales')?.children, 'Invoices');
    expect(sales?.locked).toBe(true);
    expect(sales?.path).toBeUndefined();
  });

  it('has the Master Data entries in order', () => {
    expect(labels(child(menu, 'Master Data')?.children)).toEqual([
      'Companies',
      'Materials',
      'Customers',
      'Vendors',
    ]);
  });

  it('gives locked entries no path, so they cannot navigate', () => {
    const all: MenuItem[] = [];
    const walk = (items: MenuItem[]) =>
      items.forEach((i) => {
        all.push(i);
        if (i.children) walk(i.children);
      });
    walk(menu);
    // The locked Settings sections are the exception: they keep their path (AC2 of the settings menu).
    const locked = all.filter((i) => i.locked && !i.id.startsWith('settings/'));
    expect(locked).toHaveLength(6);
    expect(locked.every((i) => i.path === undefined)).toBe(true);
  });

  it('finds an entry and its parents by path', () => {
    const found = findByPath(menu, '/process/sales/call-offs');
    expect(found?.item.label).toBe('Call-offs');
    expect(found?.trail).toEqual(['Process', 'Sales']);
  });

  describe('Settings group', () => {
    const settings = (admin: boolean) => child(buildMenu([], admin), 'Settings');

    it('AC1: lists the sections in order, with Access, Recent changes and Integrations for admins only', () => {
      const base = [
        'General',
        'Books',
        'Markets',
        'Calendars',
        'Currencies',
        'Units of measure',
        'Quality stages',
        'Parameters',
        'Document reading',
        'Data architecture',
      ];
      const locked = ['Connections', 'Ledgers', 'Valuation & result recognition'];
      expect(labels(settings(true)?.children)).toEqual([
        ...base,
        'Access',
        'Recent changes',
        'Integrations',
        ...locked,
      ]);
      expect(labels(settings(false)?.children)).toEqual([...base, ...locked]);
      expect(labels(buildMenu([]).filter((i) => i.label === 'Settings'))).toEqual(['Settings']);
    });

    it('AC1: the entries come from src/settings/sections.ts', () => {
      const visible = settingsSections.filter((s) => !s.adminOnly && !s.locked);
      expect(
        settings(false)
          ?.children?.slice(0, visible.length)
          .map((i) => i.path)
      ).toEqual(visible.map(settingsPath));
    });

    it('AC2: Connections, Ledgers and Valuation come last with a lock and keep their path', () => {
      const members = settings(false)?.children ?? [];
      expect(members.slice(-3).map((i) => [i.label, i.locked, i.path])).toEqual([
        ['Connections', true, '/settings/connections'],
        ['Ledgers', true, '/settings/ledgers'],
        ['Valuation & result recognition', true, '/settings/valuation'],
      ]);
      expect(members.slice(0, -3).some((i) => i.locked)).toBe(false);
      const admin = settings(true)?.children ?? [];
      expect(admin.slice(-3).every((i) => i.locked)).toBe(true);
      expect(admin.slice(0, -3).some((i) => i.locked)).toBe(false);
    });

    it('AC4: the group is folded unless a page is open, and only General is exact', () => {
      expect(settings(false)?.foldedUnlessActive).toBe(true);
      const general = settings(false)?.children?.[0];
      expect(general).toMatchObject({ path: '/settings', exact: true });
      expect(settings(false)?.children?.filter((i) => i.exact)).toHaveLength(1);
    });

    it('AC5: the group carries the settings-nav tour target', () => {
      expect(settings(false)?.tour).toBe('settings-nav');
    });
  });
});
