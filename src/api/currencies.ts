import { Hono } from 'hono';
import { z } from 'zod';
import { reportingCurrencyInput } from '../currencies/currencies.js';
import { getCurrencies, setReportingCurrency } from '../currencies/currencies.server.js';
import { notFound } from '../server/http.js';
import { parseJson } from '../server/validate.js';
import type { AppEnv } from '../server/types.js';

const api = new Hono<AppEnv>();

/** The base currency and every legal entity with its stored reporting currency. */
api.get('/', async (c) => {
  const tenant = c.var.tenant;
  return c.json({ ...(await getCurrencies(tenant)), canEdit: tenant.role === 'admin' });
});

const body = z.object({ reportingCurrency: reportingCurrencyInput.shape.reportingCurrency });

/** Admin only (403 otherwise). Choosing the base currency stores NULL. */
api.put('/companies/:companyId/reporting-currency', async (c) => {
  const { reportingCurrency } = await parseJson(c, body);
  const companyId = c.req.param('companyId');
  if (!(await setReportingCurrency(c.var.tenant, { companyId, reportingCurrency }))) {
    throw notFound();
  }
  return c.json({ companyId });
});

export default api;
