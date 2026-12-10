// BullMQ expiry jobs for long-lived hosts (local/VPS with Redis). On serverless (Vercel)
// set QUEUE_ENABLED=0: expiry is handled by the cron sweep in routes/webhooks.js (/webhooks/cron)
// and this module becomes a no-op stub so checkout never touches Redis/bullmq.
let queue = null;
const enabled = () => process.env.QUEUE_ENABLED !== '0' && process.env.VERCEL !== '1'; // Vercel is serverless: cron sweep instead
function getQueue() {
  if (!queue) {
    const { Queue } = require('bullmq');
    const IORedis = require('ioredis');
    queue = new Queue('expiry', { connection: new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', { maxRetriesPerRequest: null }) });
  }
  return queue;
}
exports.expiryQueue = { add: (...a) => enabled() ? getQueue().add(...a) : Promise.resolve() };
exports.start = async () => {
  if (!enabled()) { console.log('queue disabled — expiry handled by cron sweep'); return; }
  const { Worker } = require('bullmq');
  const IORedis = require('ioredis');
  const conn = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', { maxRetriesPerRequest: null });
  const orders = require('./orders');
  const { q } = require('./db');
  new Worker('expiry', async job => {
    if (job.name === 'expire') return orders.reconcile(job.data.orderId);
    if (job.name === 'sweep') {
      const r = await q(`select id from orders where status='awaiting_payment' and expires_at < now()`);
      for (const o of r.rows) await orders.reconcile(o.id);
    }
  }, { connection: conn }).on('failed', (j, e) => console.error('job failed', j?.name, e.message));
  // safety net: sweep every minute even if a delayed job was lost
  await getQueue().add('sweep', {}, { repeat: { every: 60000 }, jobId: 'sweep' });
};
