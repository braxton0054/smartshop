const router = require('express').Router();
const crypto = require('crypto');
const orders = require('../orders');
const wa = require('../whatsapp');
const { q } = require('../db');
const ok = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// PayHero callback. The token only filters noise; real trust comes from orders.confirm() re-checking PayHero's status API.
const payheroCb = (req, res) => {
  if (!ok(req.query.token, process.env.WEBHOOK_SECRET)) return res.sendStatus(401);
  res.sendStatus(200);
  const r = req.body?.response || {};
  if (!r.ExternalReference) return;
  orders.confirm(r.ExternalReference, r).then(x => console.log('payhero cb', r.ExternalReference, x)).catch(e => console.error('cb', e));
};
router.post('/payhero', payheroCb);
router.post('/payheroCallback', payheroCb); // dashboard-configured callback path
// OpenWA incoming-message webhook (registered from whatsapp.start() when BASE_URL is public).
// Same token pattern as PayHero; payloads are still schema-validated/deduped in whatsapp.handleWebhook,
// and polling remains as a backstop if deliveries are missed.
router.post('/openwa', async (req, res) => {
  if (!ok(req.query.token, process.env.WEBHOOK_SECRET)) return res.sendStatus(401);
  // Await processing (bounded) so serverless functions aren't frozen mid-AI-reply; wa_id dedupe makes OpenWA retries safe.
  try { await Promise.race([wa.handleWebhook(req.body), new Promise(r => setTimeout(r, 25000))]); } catch (e) { console.error('wa webhook', e.message); }
  res.sendStatus(200);
});
// Cron tick (Vercel Cron or any external pinger): force-poll OpenWA once, re-ensure the webhook,
// and sweep expired awaiting_payment orders. Auth: `Authorization: Bearer $CRON_SECRET` (Vercel Cron
// sends this automatically when CRON_SECRET is set) or `?token=$CRON_SECRET`.
const tick = async (req, res) => {
  const token = req.query.token || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!process.env.CRON_SECRET || !ok(token, process.env.CRON_SECRET)) return res.sendStatus(401);
  const sweep = async () => { const r = await q(`select id from orders where status='awaiting_payment' and expires_at < now()`); for (const o of r.rows) await orders.reconcile(o.id); return r.rows.length; };
  const results = await Promise.allSettled([wa.pollOnce(true), wa.ensureWebhook(), sweep()]);
  res.json({ ok: true, at: new Date().toISOString(), results: results.map(r => r.status) });
};
router.get('/cron', tick);
router.post('/cron', tick);
module.exports = router;
