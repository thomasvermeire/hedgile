// @vitest-environment jsdom
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FilterBar } from './FilterBar';
import { DateField } from './FormTemplate';

const root = join(__dirname, '..', '..');
const css = readFileSync(join(root, 'src/styles/app.css'), 'utf8');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function declarations(selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
  const match = new RegExp(`(?:^|})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css);
  if (!match?.[1]) throw new Error(`no rule for ${selector}`);
  return Object.fromEntries(
    match[1]
      .split(';')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const i = line.indexOf(':');
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      })
  );
}

const CONTROL_SELECTOR =
  '.filter-bar__control,\n.filter-bar .field input,\n.filter-bar .field select';

function renderBar() {
  return render(
    <FilterBar
      search={{ label: 'Name, city or VAT number', value: '', onChange: () => undefined }}
      filters={[
        {
          label: 'Country',
          allLabel: 'All countries',
          value: '',
          options: [],
          onChange: () => undefined,
        },
        {
          label: 'Method',
          allLabel: 'All methods',
          value: '',
          options: [],
          onChange: () => undefined,
        },
      ]}
    >
      <DateField label="Created from" name="from" defaultValue="" />
    </FilterBar>
  );
}

describe('Filter bar', () => {
  it('AC1: the search box, every filter dropdown and date field share one 44 px style and line up', () => {
    renderBar();
    const controls = [
      screen.getByRole('searchbox', { name: 'Name, city or VAT number' }),
      screen.getByRole('combobox', { name: 'Country' }),
      screen.getByRole('combobox', { name: 'Method' }),
      screen.getByRole('textbox', { name: 'Created from' }),
    ];
    // every control falls under the one shared rule
    const selectors = CONTROL_SELECTOR.split(',').map((s) => s.trim());
    for (const control of controls) {
      expect(selectors.some((s) => control.matches(s))).toBe(true);
    }
    const rule = declarations(CONTROL_SELECTOR);
    expect(rule).toMatchObject({
      height: '44px',
      'min-height': '44px',
      border: '1px solid #d1d5db',
      'border-radius': '10px',
      padding: '0 12px',
      'font-size': '14px',
      background: '#fff',
      'box-sizing': 'border-box',
      margin: '0',
    });
    // every control sits in a column with its label on top, and the bar aligns the columns'
    // bottoms, so equal heights make tops and bottoms line up
    expect(declarations('.filter-bar')['align-items']).toBe('flex-end');
    for (const control of controls) {
      const column = control.closest('.filter-bar__field, .filter-bar .field');
      expect(column).not.toBeNull();
      expect(column?.querySelector('.filter-bar__label, label')).not.toBeNull();
    }
    // no other rule gives these controls another height or padding
    expect(css).not.toMatch(/\.filter-bar[^{]*(select|input)[^{]*\{[^}]*padding:\s*8px/);
  });

  it('AC1: a failure path: a control outside the shared rule would not match it', () => {
    const { container } = render(<input className="something-else" />);
    const input = container.querySelector('input');
    const selectors = CONTROL_SELECTOR.split(',').map((s) => s.trim());
    expect(selectors.some((s) => input?.matches(s))).toBe(false);
  });

  it('AC2: Contracts, Companies, Materials, Customers and Vendors render their filters through the one FilterBar', () => {
    const lists = {
      Contracts: 'src/contracts/ContractsList.tsx',
      Companies: 'src/master-data/CompanyPages.tsx',
      Materials: 'src/master-data/MaterialPages.tsx',
      'Customers and Vendors': 'src/partners/PartnerPages.tsx',
    };
    for (const file of Object.values(lists)) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, file).toMatch(/<ListPage\b/);
      expect(source, file).not.toMatch(/<select\b[^>]*filter|className="filter-bar/);
    }
    expect(readFileSync(join(root, 'src/ui/ListPage.tsx'), 'utf8')).toMatch(/<FilterBar\b/);
    // the filter bar markup lives in one component only
    const owners: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) {
          if (/className="filter-bar"/.test(readFileSync(path, 'utf8'))) owners.push(path);
        }
      }
    };
    walk(join(root, 'src'));
    expect(owners.map((p) => p.slice(root.length + 1))).toEqual(['src/ui/FilterBar.tsx']);
  });
});
