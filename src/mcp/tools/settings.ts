import { z } from 'zod';
import { listBookMetals } from '../../books/books.server.js';
import { parameterDefinitions, parameterKeys, unitRuleKeys } from '../../parameters/registry.js';
import { getParameter } from '../../parameters/parameters.server.js';
import { getTestMode } from '../../posting/test-mode.server.js';
import { getRoundingRules, listUnits } from '../../units/settings.server.js';
import { organisationTool } from './types.js';

/** The organisation's settings that figures depend on: book metals, units of measure, rounding, tolerances. */
export const getSettings = organisationTool({
  name: 'get_settings',
  title: 'Settings of the organisation',
  description:
    'The organisation settings: book metals with their base unit, currency and active periods; units of measure with their conversion factors per 1 kg and the rounding rules; parameters such as the three-way-match tolerance and the goods receipt deviation threshold (all in %); and whether test mode is on.',
  readOnly: true,
  input: z.object({}),
  run: async (ctx) => {
    const tenant = ctx.tenant;
    const [books, units, rounding, testMode] = await Promise.all([
      listBookMetals(tenant, ctx.now()),
      listUnits(tenant),
      getRoundingRules(tenant),
      getTestMode(tenant),
    ]);
    const parameters = await Promise.all(
      parameterKeys
        .filter((key) => !unitRuleKeys.includes(key))
        .map(async (key) => ({
          key,
          label: parameterDefinitions[key].label,
          unit: parameterDefinitions[key].unit,
          value: String(await getParameter(tenant, key)),
        }))
    );
    return {
      organisation: { id: tenant.organisationId, name: tenant.organisationName },
      testMode,
      bookMetals: books.map((b) => ({
        id: b.id,
        symbol: b.symbol,
        name: b.name,
        baseUom: b.baseUom,
        baseCurrency: b.baseCurrency,
        activeToday: b.activeToday,
        periods: b.periods,
        url: `${ctx.baseUrl}/settings/books`,
      })),
      units: units.map((u) => ({ ...u, url: `${ctx.baseUrl}/settings/units` })),
      rounding,
      parameters: parameters.map((p) => ({ ...p, url: `${ctx.baseUrl}/settings/parameters` })),
    };
  },
});
