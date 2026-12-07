import { createApp } from '../src/server/app';

// /api/*, /auth/*, /health and /attachments/* reach the Worker first (wrangler assets.run_worker_first);
// everything else is the static SPA.
export default {
  fetch: createApp().fetch,
} satisfies ExportedHandler<Env>;
