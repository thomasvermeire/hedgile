/**
 * Every SQL migration as text, read when the app is built (Vite `import.meta.glob`), so the data
 * architecture page is drawn from the same files `pnpm db:migrate` applies and cannot go stale.
 */
const files = import.meta.glob('/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export const migrationFiles: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, text]) => [path.replace(/^\//, ''), String(text)])
);
