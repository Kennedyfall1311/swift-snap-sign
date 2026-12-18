import pg from 'pg';

let pool: pg.Pool | undefined;
export function database() {
  if (!process.env['DATABASE_URL']) throw new Error('DATABASE_URL não configurada');
  if (!pool) {
    // Cada processo do PM2 abre o seu próprio conjunto de conexões; PG_POOL_MAX ajusta o tamanho.
    const max = Number(process.env['PG_POOL_MAX']);
    pool = new pg.Pool({
      connectionString: process.env['DATABASE_URL'],
      max: Number.isInteger(max) && max > 0 && max <= 100 ? max : 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      keepAlive: true,
    });
    pool.on('error', (error) => console.error('Conexão ociosa com o banco falhou', error.message));
  }
  return pool;
}

export function iso(value: Date | string | null): string | null {
  return value ? new Date(value).toISOString() : null;
}
