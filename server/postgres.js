import pg from 'pg';

export function openPostgres(connectionString) {
  if (!connectionString) throw new Error('PostgreSQL connection is not configured.');
  const pool = new pg.Pool({
    connectionString, connectionTimeoutMillis: 5000, idleTimeoutMillis: 15000, max: 3,
  });
  pool.on('error', () => console.error('A connection to PostgreSQL was lost.'));
  return {
    query: pool.query.bind(pool),
    async transaction(run) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await run({ query: client.query.bind(client), exec: client.query.bind(client) });
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    close: pool.end.bind(pool),
  };
}
