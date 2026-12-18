import { createFileRoute } from '@tanstack/react-router';

/** Liveness check for monitoring: says only whether the database and the file folder answer; no data is returned. */
export const Route = createFileRoute('/api/public/health')({
  server: { handlers: {
    GET: async () => {
      const headers = { 'Cache-Control': 'no-store' };
      if (!process.env['DATABASE_URL']) return Response.json({ ok: true }, { headers });
      let database = false, storage = false;
      try {
        const { database: pool } = await import('@/lib/vps/db.server');
        await pool().query('SELECT 1');
        database = true;
      } catch { /* reported below */ }
      try {
        const { access, constants } = await import('node:fs/promises');
        await access(process.env['PRIVATE_STORAGE_ROOT'] ?? '', constants.R_OK | constants.W_OK);
        storage = true;
      } catch { /* reported below */ }
      const ok = database && storage;
      return Response.json({ ok, database, storage }, { status: ok ? 200 : 503, headers });
    },
  } },
});
