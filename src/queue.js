const { Queue, Worker } = require('bullmq');
const IORedis = require('ioredis');
const conn = new IORedis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', { maxRetriesPerRequest: null });
const expiryQueue = new Queue('expiry', { connection: conn });
exports.expiryQueue = expiryQueue;
exports.start = async () => {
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
  await expiryQueue.add('sweep', {}, { repeat: { every: 60000 }, jobId: 'sweep' });
};
