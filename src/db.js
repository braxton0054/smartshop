const { Pool, types } = require('pg');
types.setTypeParser(1700, parseFloat); // numeric -> number
types.setTypeParser(20, parseInt);     // bigint -> number
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 10, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000, keepAlive: true });
// Idle clients dropped during network blips emit 'error' on the pool; without a listener Node crashes the process.
pool.on('error', e => console.error('pg pool', e.code || '', e.message));
const q = (t, p) => pool.query(t, p);
async function tx(fn) {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
module.exports = { pool, q, tx };
